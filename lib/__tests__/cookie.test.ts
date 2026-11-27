import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { adminCookieValue } from "../passcode";

/**
 * The consultant cookie, 2026-11-27. It was a plain hash of the passcode, so
 * the cookie for any guess could be computed by anyone and tried on /admin
 * without going near the sign-in page or its limit on wrong guesses.
 * The passcodes below are made up for the test.
 */

const MADE_UP = "not-a-real-passcode";

test("consultant cookie: it is not the old hash, which anyone could compute", () => {
  const old = createHash("sha256").update(`rgs-admin-v1:${MADE_UP}`).digest("hex");
  assert.notEqual(adminCookieValue(MADE_UP, "a-server-secret"), old);
  assert.notEqual(adminCookieValue(MADE_UP, ""), old);
});

test("consultant cookie: it depends on the server's secret, not only on the passcode", () => {
  const a = adminCookieValue(MADE_UP, "one-secret");
  const b = adminCookieValue(MADE_UP, "another-secret");
  assert.notEqual(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, adminCookieValue(MADE_UP, "one-secret"));
});

test("consultant cookie: a new passcode makes every old cookie useless", () => {
  assert.notEqual(adminCookieValue(MADE_UP, "s"), adminCookieValue("another-made-up-one", "s"));
});
