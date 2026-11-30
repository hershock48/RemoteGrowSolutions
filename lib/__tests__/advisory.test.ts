import assert from "node:assert/strict";
import { test } from "node:test";

test("a room with no runs is charted by date over the 60 days up to its newest entry", async () => {
  const { datedFrom, datedReadings, DATED_WINDOW_DAYS } = await import("../series");
  const { dateTicks } = await import("../chart");
  const e = (day: string, at = 0) => ({ id: day + at, day, at, tempF: 78 }) as never;
  const entries = [e("2026-11-27"), e("2026-11-20", 2), e("2026-11-20", 1), e("2026-08-01")];
  assert.equal(DATED_WINDOW_DAYS, 60);
  assert.equal(datedFrom([]), null);
  const from = datedFrom(entries)!;
  assert.equal(from, "2026-09-29");
  const rs = datedReadings(entries, from);
  // The August entry is outside the window; a day's two entries keep their order.
  assert.deepEqual(rs.map((r) => r.day), [52, 52, 59]);
  assert.deepEqual(rs.slice(0, 2).map((r) => (r.c as { at: number }).at), [1, 2]);
  // Whole-day ticks: daily for a short span, weekly for a long one, never more than 13.
  assert.deepEqual(dateTicks([52, 59], String).map((t) => t.label), ["52", "53", "54", "55", "56", "57", "58", "59"]);
  const wide = dateTicks([0, 59], String);
  assert.deepEqual(wide.map((t) => t.at), [0, 7, 14, 21, 28, 35, 42, 49, 56]);
  assert.ok(wide.length <= 13);
  assert.deepEqual(dateTicks([5, 5], String), [{ at: 5, label: "5" }]);
});
