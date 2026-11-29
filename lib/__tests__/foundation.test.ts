import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { daysAgo, fmtDayName, fmtShortDate, fmtStamp } from "../dates";
import { claimToken, once, pruneTokens } from "../once";
import { confirmedBy, MAX_AGE_MS, plan, readCopy, refusedBy, sameAs, savedAtLabel, storageKey, type Copy } from "../keeptyped";
import { STATUS_HEX, STATUS_PRINT_HEX } from "../status";
import { SCHEMA } from "../schema";

/**
 * The shared building blocks of 2026-11-28 (FOUNDATION.md): the date words,
 * the one-press token, the decisions behind KeepTyped and the status colours.
 */

const NB = " "; // the no-break space fmtStamp puts before AM and PM

test("dates: a day, a short date, and the year only when it is not this year's", () => {
  assert.equal(fmtDayName("2026-11-28"), "Sat Nov 28");
  assert.equal(fmtDayName("2026-11-28", "2026-12-01"), "Sat Nov 28");
  assert.equal(fmtDayName("2025-11-28", "2026-01-02"), "Fri Nov 28, 2025");
  assert.equal(fmtShortDate("2026-11-28"), "Nov 28");
  assert.equal(fmtShortDate("2026-12-31", "2027-01-01"), "Dec 31, 2026");
  assert.equal(fmtShortDate("not a day"), "not a day");
});

test("dates: a stamp is in the zone it is given, with no seconds", () => {
  const ms = Date.UTC(2026, 10, 24, 0, 30); // 7:30 PM in Michigan on Nov 23
  const now = Date.UTC(2026, 10, 28, 12);
  assert.equal(fmtStamp(ms, "America/Detroit", undefined, now), `Nov 23, 7:30${NB}PM`);
  assert.equal(fmtStamp(ms, "UTC", undefined, now), `Nov 24, 12:30${NB}AM`);
  // A moment in an earlier year carries the year.
  assert.equal(fmtStamp(Date.UTC(2025, 5, 1, 16, 5), "America/Detroit", undefined, now), `Jun 1, 2025, 12:05${NB}PM`);
});

test("dates: the zone is named only when the clock differs from the facility's", () => {
  const ms = Date.UTC(2026, 10, 24, 0, 30);
  const now = Date.UTC(2026, 10, 28, 12);
  // Detroit and New York read the same: no name.
  assert.equal(fmtStamp(ms, "America/New_York", "America/Detroit", now), `Nov 23, 7:30${NB}PM`);
  assert.equal(fmtStamp(ms, "America/Detroit", "America/Detroit", now), `Nov 23, 7:30${NB}PM`);
  // A facility in Pacific time, read on the consultant's Michigan clock.
  assert.equal(fmtStamp(ms, "America/Detroit", "America/Los_Angeles", now), `Nov 23, 7:30${NB}PM EST`);
  assert.equal(fmtStamp(ms, "America/Los_Angeles", "America/Detroit", now), `Nov 23, 4:30${NB}PM PST`);
  // Summer time names its own zone.
  assert.equal(fmtStamp(Date.UTC(2026, 6, 4, 18), "America/Detroit", "America/Chicago", now), `Jul 4, 2:00${NB}PM EDT`);
  // A zone the clock does not know never throws.
  assert.match(fmtStamp(ms, "Not/AZone", undefined, now), /UTC$/);
  assert.equal(fmtStamp(ms, "America/Detroit", "Not/AZone", now), `Nov 23, 7:30${NB}PM`);
});

test("dates: how long ago, in calendar days", () => {
  assert.equal(daysAgo("2026-11-28", "2026-11-28"), "today");
  assert.equal(daysAgo("2026-11-27", "2026-11-28"), "yesterday");
  assert.equal(daysAgo("2026-11-17", "2026-11-28"), "11 days ago");
  assert.equal(daysAgo("2026-11-29", "2026-11-28"), "tomorrow");
  assert.equal(daysAgo("2026-12-01", "2026-11-28"), "in 3 days");
  assert.equal(daysAgo("2026-02-28", "2026-03-01"), "yesterday");
  assert.equal(daysAgo("bad", "2026-11-28"), "");
});

async function db() {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  const q = { query: async (sql: string, params?: unknown[]) => ({ rows: (await pg.query(sql, params as never[])).rows as Record<string, unknown>[] }) };
  return { pg, q };
}

test("once: the first use of a token is true, every repeat false, on PGlite", async () => {
  const { pg, q } = await db();
  const t = "a".repeat(32);
  assert.equal(await once(t, q), true);
  assert.equal(await once(t, q), false);
  assert.equal(await once(t, q), false);
  assert.equal(await once("b".repeat(32), q), true);
  // Two presses that arrive together: one wins.
  const both = await Promise.all([once("c".repeat(32), q), once("c".repeat(32), q)]);
  assert.deepEqual(both.sort(), [false, true]);
  await pg.close();
});

test("once: no token, or one not of our shape, lets the post through and stores nothing", async () => {
  const { pg, q } = await db();
  assert.equal(await once(null, q), true);
  assert.equal(await once("", q), true);
  assert.equal(await once("short", q), true);
  assert.equal(await once("has spaces and is long enough", q), true);
  assert.equal(await once("x".repeat(65), q), true);
  assert.equal(await once("x".repeat(65), q), true);
  const { rows } = await q.query(`SELECT count(*)::int AS n FROM once_tokens`);
  assert.equal(rows[0].n, 0);
  await pg.close();
});

test("once: tokens older than a day are pruned, newer ones kept", async () => {
  const { pg, q } = await db();
  await q.query(`INSERT INTO once_tokens (token, at) VALUES ($1, now() - interval '25 hours'), ($2, now() - interval '23 hours')`, ["old".padEnd(32, "0"), "new".padEnd(32, "0")]);
  await pruneTokens(q);
  const { rows } = await q.query(`SELECT token FROM once_tokens ORDER BY token`);
  assert.deepEqual(rows.map((r) => r.token), ["new".padEnd(32, "0")]);
  // A pruned token is new again, which is fine: a repeat comes within seconds.
  assert.equal(await claimToken(q, "old".padEnd(32, "0")), true);
  // The schema runs twice without complaint, as it does on every cold start.
  await pg.exec(SCHEMA);
  await pg.close();
});

test("once: claimToken prunes at most once an hour", async () => {
  const { pg, q } = await db();
  let deletes = 0;
  const counted = { query: (sql: string, params?: unknown[]) => ((deletes += /^DELETE/.test(sql) ? 1 : 0), q.query(sql, params)) };
  const t0 = Date.UTC(2030, 0, 1);
  await claimToken(counted, "d".repeat(32), t0);
  await claimToken(counted, "e".repeat(32), t0 + 1000);
  await claimToken(counted, "f".repeat(32), t0 + 3_600_000);
  assert.equal(deletes, 2);
  await pg.close();
});

const copy = (fields: Copy["fields"], extra: Partial<Copy> = {}): Copy => ({ at: 1_000_000, fields, ...extra });

test("keeptyped: a stored copy is read back, and anything old or odd is not", () => {
  const now = 1_000_000 + 60_000;
  assert.deepEqual(readCopy(JSON.stringify(copy({ name: ["Flower 01"] }, { sent: 1_000_500 })), now), copy({ name: ["Flower 01"] }, { sent: 1_000_500, from: undefined, files: undefined }));
  assert.equal(readCopy(null, now), null);
  assert.equal(readCopy("not json", now), null);
  assert.equal(readCopy(JSON.stringify({ at: 1, fields: { a: [2] } }), now), null);
  assert.equal(readCopy(JSON.stringify({ at: 1_000_000, fields: [] }), now), null);
  assert.equal(readCopy(JSON.stringify(copy({ a: ["x"] })), 1_000_000 + MAX_AGE_MS + 1), null);
  assert.deepEqual(readCopy(JSON.stringify(copy({}, { files: ["photo", 3] as unknown as string[] })), now)?.files, ["photo"]);
  assert.equal(storageKey("demo:room:new"), "keep:demo:room:new");
});

test("keeptyped: the same values need no putting back; a box the form lost is skipped", () => {
  assert.equal(sameAs({ a: ["1"], b: ["x", "y"] }, { a: ["1"], b: ["x", "y"], c: [""] }), true);
  assert.equal(sameAs({ a: ["1"] }, { a: ["2"] }), false);
  assert.equal(sameAs({ tick: ["yes"] }, { tick: [] }), false);
  assert.equal(sameAs({ gone: ["7"] }, { a: [""] }), true);
});

test("keeptyped: refused puts back at once, sent offers, typed-only waits, done clears", () => {
  const blank = { name: [""], kind: ["flower"] };
  const typed = copy({ name: ["Flower 09"], kind: ["veg"] });
  const sent = copy({ name: ["Flower 09"], kind: ["veg"] }, { sent: 1_000_100 });
  assert.equal(plan({ copy: null, form: blank, refused: true, done: false }), "none");
  assert.equal(plan({ copy: sent, form: blank, refused: true, done: false }), "restore");
  // Another form on the page was refused: this one was never sent, so it waits.
  assert.equal(plan({ copy: typed, form: blank, refused: true, done: false }), "none");
  assert.equal(plan({ copy: sent, form: blank, refused: false, done: false }), "offer");
  assert.equal(plan({ copy: typed, form: blank, refused: false, done: false }), "none");
  assert.equal(plan({ copy: sent, form: blank, refused: true, done: true }), "clear");
  // The form already shows what was sent: an edit form drawn from the saved record.
  assert.equal(plan({ copy: sent, form: { name: ["Flower 09"], kind: ["veg"] }, refused: false, done: false }), "clear");
  assert.equal(plan({ copy: sent, form: { name: ["Flower 09"], kind: ["veg"] }, refused: true, done: false }), "none");
});

test("keeptyped: a saved= page does not confirm a send made from it that then failed", () => {
  const blank = { note: [""] };
  const here = "/f/demo/rooms/r1?saved=1";
  const sentHere = copy({ note: ["typed after the last save"] }, { sent: 1_000_100, from: here });
  // Sent from this very page, then the page failed and was drawn again: offer it.
  assert.equal(plan({ copy: sentHere, form: blank, refused: false, done: true, here }), "offer");
  // Sent from the form's own page and landed here: confirmed.
  assert.equal(plan({ copy: { ...sentHere, from: "/f/demo/rooms/r1/edit" }, form: blank, refused: false, done: true, here }), "clear");
  // A copy from before `from` was recorded is confirmed by done, as before.
  assert.equal(plan({ copy: { ...sentHere, from: undefined }, form: blank, refused: false, done: true, here }), "clear");
  assert.equal(readCopy(JSON.stringify(sentHere), 1_000_200)?.from, here);
});

test("keeptyped: the address says refused or saved", () => {
  assert.equal(refusedBy("?err=lights"), true);
  assert.equal(refusedBy("?err="), false);
  assert.equal(refusedBy("?saved=1"), false);
  assert.equal(confirmedBy("?saved=checkin"), true);
  assert.equal(confirmedBy("?room=r1&day=2026-11-28"), false);
});

test("keeptyped: the time of a copy, on the person's clock", () => {
  const at = Date.UTC(2026, 10, 28, 14, 14); // 9:14 AM in Michigan
  assert.equal(savedAtLabel(at, at + 3_600_000, "America/Detroit"), `9:14${NB}AM`);
  assert.equal(savedAtLabel(at, at + 3 * 86_400_000, "America/Detroit"), `Nov 28, 9:14${NB}AM`);
});

/* The status colours: WCAG contrast, so a change here cannot quietly drop below it. */
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("status: every tone reads as text on every dark ground, and in print on paper", () => {
  for (const ground of ["#060403", "#151010", "#1E1715"]) for (const hex of Object.values(STATUS_HEX)) assert.ok(contrast(hex, ground) >= 4.5, `${hex} on ${ground}`);
  for (const hex of Object.values(STATUS_PRINT_HEX)) assert.ok(contrast(hex, "#FFFFFF") >= 4.5, `${hex} on paper`);
  // Out of range is no longer the brand accent.
  assert.notEqual(STATUS_HEX.warn.toUpperCase(), "#F5A83C");
  assert.equal(new Set([STATUS_HEX.ok, STATUS_HEX.warn, STATUS_HEX.miss]).size, 3);
});
