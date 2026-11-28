import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TASKS, taskStates } from "../tasks";
import { runReadings } from "../series";
import type { Checkin, Cycle, Room } from "../types";

/**
 * 2026-11-28: a photo of the paper runoff sheet counts as the day's runoff,
 * and a run's entries are read by the run, not by "the latest few".
 */

const room = { id: "r1", facilityId: "f1", name: "Flower 01", kind: "flower", feedZones: 2, emittersPerPlant: 2, emitterGph: 0.5, vegDays: 21, flowerDays: 63, targets: { tempF: [76, 82], rh: [55, 65], runoffPct: [10, 20] } } as Room;
const ci = (day: string, extra: Partial<Checkin> = {}): Checkin => ({ id: `k${day}`, facilityId: "f1", roomId: "r1", at: 0, day, observations: "", submittedBy: "client", ...extra });
// 2026-11-25 is a Wednesday.
const DAY = "2026-11-25";
const runoff = (entries: Checkin[], photosOn = true) =>
  taskStates(DEFAULT_TASKS, { room, day: DAY, entries, ticks: new Set(), uploads: [], openAssigned: 0, photosOn }).find((s) => s.task.id === "runoff")!;

test("sheet photo: it ticks the runoff line and says what the tick rests on", () => {
  const s = runoff([ci(DAY, { sheetUrl: "https://store.example/sheet.jpg" })]);
  assert.equal(s.done, true);
  assert.equal(s.how, "auto");
  assert.equal(s.hint, "from the sheet photo");
});

test("sheet photo: typed reads for every zone still tick it, with no hint", () => {
  const zones = [1, 2].flatMap((zone) => [1, 2].map((n) => ({ zone, source: "plant" as const, n, ec: 3.5, ph: 6, ml: 240 })));
  const s = runoff([ci(DAY, { zones })]);
  assert.equal(s.done, true);
  assert.equal(s.hint, undefined);
});

test("sheet photo: a day with neither is not done, and yesterday's sheet does not count for today", () => {
  assert.equal(runoff([ci(DAY, { tempF: 79 })]).done, false);
  assert.equal(runoff([ci("2026-11-24", { sheetUrl: "https://store.example/sheet.jpg" })]).done, false);
});

test("sheet photo: with nowhere to keep photos, a stray address ticks nothing", () => {
  assert.equal(runoff([ci(DAY, { sheetUrl: "https://store.example/sheet.jpg" })], false).done, false);
});

test("sheet photo: partly typed zones keep their count until a sheet arrives", () => {
  const one = [{ zone: 1, source: "plant" as const, n: 1, ec: 3.5, ph: 6, ml: 240 }, { zone: 1, source: "plant" as const, n: 2, ec: 3.4, ph: 6, ml: 230 }];
  assert.equal(runoff([ci(DAY, { zones: one })]).hint, "1 of 2 zones");
  assert.equal(runoff([ci(DAY, { zones: one, sheetUrl: "https://store.example/sheet.jpg" })]).done, true);
});

test("run history: a run is its own entries, whichever run is on now", () => {
  const past: Cycle = { id: "c-old", facilityId: "f1", roomId: "r1", genetic: "Gelato 41", flipDate: "2026-07-18", harvestedOn: "2026-09-19", status: "harvested", createdAt: 0 };
  const now: Cycle = { id: "c-new", facilityId: "f1", roomId: "r1", genetic: "GMO", flipDate: "2026-09-26", status: "active", createdAt: 0 };
  const all = [
    ci("2026-11-25", { cycleId: "c-new", tempF: 79 }),
    ci("2026-09-18", { cycleId: "c-old", tempF: 78, videoUrl: "https://store.example/v.mp4" }),
    // Saved before entries carried a run id: placed by its date.
    ci("2026-08-01", { tempF: 77 }),
    // Between the two runs: belongs to neither.
    ci("2026-09-22", { tempF: 70 }),
  ];
  assert.deepEqual(runReadings(all, past).map((r) => r.c.day), ["2026-08-01", "2026-09-18"]);
  assert.deepEqual(runReadings(all, now).map((r) => r.c.day), ["2026-11-25"]);
  assert.equal(runReadings(all, past).filter((r) => r.c.videoUrl).length, 1);
});
