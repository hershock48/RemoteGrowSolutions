import { test } from "node:test";
import assert from "node:assert/strict";
import { byWeek, checkRun, closedByNextRun, closerOf, holdsNothing, isPhantomRun, isVoidRun, overlapping, ownerOf, refile, reopenable, runErrText, runNote, RUN_ERR_FIELD, sameDays, strays } from "../runs";
import { ownHarvest, quarterKpis, quarterOf, runDays, runReadings, timeline, withRunTargets, ecSeries } from "../series";
import { runCsv, csvCell, csvName } from "../runcsv";
import type { Checkin, Cycle, Room } from "../types";

/**
 * Runs: start, end, correct and review (2026-11-28). The dates a run may
 * take, the entries its flip claims, the run's own length and targets, the
 * quarter tiles that ignore runs a double press made, and the CSV.
 */

const TODAY = "2026-11-28";
const room: Room = {
  id: "r1", facilityId: "f1", name: "Flower 01", kind: "flower", fixtureModel: "", fixtureCount: 42, canopySqft: 640, substrate: "Coco", containerGal: 3,
  plantsPerLight: 12, emittersPerPlant: 2, emitterGph: 0.5, vegDays: 21, flowerDays: 63, hvac: "", dehu: "", controller: "", sensorPlatform: "", genetics: "",
  targets: { tempF: [76, 82], rh: [48, 58], feedEc: [2.4, 2.8], runoffEcMax: 4.5, runoffPct: [10, 20] }, createdAt: 0,
};
const run = (id: string, extra: Partial<Cycle>): Cycle => ({ id, facilityId: "f1", roomId: "r1", genetic: "GMO", flipDate: "2026-11-23", status: "active", createdAt: 0, ...extra });
const entry = (day: string, extra: Partial<Checkin> = {}): Checkin => ({ id: `chk_r1_${day}`, facilityId: "f1", roomId: "r1", at: Date.parse(`${day}T12:00:00Z`), day, observations: "", submittedBy: "client", ...extra });

test("a flip in the future, a typed year and a harvest before the flip are refused, each on its own box", () => {
  assert.equal(checkRun({ flipDate: "2026-12-03", status: "active" }, TODAY)?.err, "flip-future");
  assert.equal(checkRun({ flipDate: "2020-01-06", status: "active" }, TODAY)?.err, "flip-old");
  assert.equal(checkRun({ flipDate: "2026-13-01", status: "active" }, TODAY)?.err, "flip-date");
  assert.equal(checkRun({ flipDate: TODAY, status: "active" }, TODAY), null);
  // A year of back-fill stays open.
  assert.equal(checkRun({ flipDate: "2025-11-29", status: "active" }, TODAY), null);
  const h = checkRun({ flipDate: "2026-11-23", harvestedOn: "2026-11-01", status: "harvested" }, TODAY);
  assert.deepEqual(h, { err: "harvest-before-flip", field: "harvestedOn" });
  assert.equal(checkRun({ flipDate: "2026-09-01", harvestedOn: "2026-11-29", status: "harvested" }, TODAY)?.err, "harvest-future");
  assert.equal(checkRun({ flipDate: "2026-09-01", harvestedOn: "", status: "harvested" }, TODAY)?.err, "harvest-date");
  // A harvest on the flip day itself is a one-day run, not a mistake the form can see.
  assert.equal(checkRun({ flipDate: "2026-11-23", harvestedOn: "2026-11-23", status: "harvested" }, TODAY), null);
  assert.equal(RUN_ERR_FIELD["flip-future"], "flipDate");
  assert.equal(RUN_ERR_FIELD["harvest-before-flip"], "harvestedOn");
});

test("a planned harvest has to fall after the flip and within a year of it", () => {
  assert.equal(checkRun({ flipDate: "2026-11-23", plannedHarvest: "2026-11-18", status: "active" }, TODAY)?.err, "planned-before-flip");
  assert.equal(checkRun({ flipDate: "2026-11-23", plannedHarvest: "2026-11-23", status: "active" }, TODAY)?.err, "planned-before-flip");
  assert.equal(checkRun({ flipDate: "2026-11-23", plannedHarvest: "2027-12-20", status: "active" }, TODAY)?.err, "planned-far");
  assert.equal(checkRun({ flipDate: "2026-11-23", plannedHarvest: "2027-01-24", status: "active" }, TODAY), null);
  assert.equal(checkRun({ flipDate: "2026-11-23", plannedHarvest: undefined, status: "active" }, TODAY), null);
});

test("runs in one room never share a day, except a flip on the day the last run was cut", () => {
  const before = run("old", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-22", outcome: { note: "" } });
  assert.equal(overlapping({ flipDate: "2026-11-22", status: "active" }, [before]), null);
  assert.equal(overlapping({ flipDate: "2026-11-21", status: "active" }, [before])?.id, "old");
  const clash = checkRun({ flipDate: "2026-11-20", status: "active" }, TODAY, [before]);
  assert.deepEqual(clash, { err: "overlap", field: "flipDate", with: "old" });
  // Correcting the finished run's harvest into the run that is on points at the harvest box.
  const on = run("on", { flipDate: "2026-11-23" });
  assert.deepEqual(checkRun({ id: "old", flipDate: "2026-09-01", harvestedOn: "2026-11-25", status: "harvested" }, TODAY, [on]), { err: "overlap", field: "harvestedOn", with: "on" });
  // Two runs never flip on the same day.
  assert.equal(overlapping({ flipDate: "2026-11-23", status: "active" }, [run("x", { flipDate: "2026-11-23", status: "harvested", harvestedOn: "2026-11-23" })])?.id, "x");
  // A run with no days holds nothing, and a run is never judged against itself.
  const phantom = run("ghost", { flipDate: "2026-11-23", status: "harvested", harvestedOn: "2026-11-22" });
  assert.equal(overlapping({ flipDate: "2026-11-23", status: "active" }, [phantom]), null);
  assert.equal(overlapping({ id: "on", flipDate: "2026-11-23", status: "active" }, [on]), null);
});

test("a double press's leftover and a run closed by starting the next one are told apart from real harvests", () => {
  const phantom = run("ghost", { status: "harvested", harvestedOn: "2026-11-22" });
  assert.ok(isVoidRun(phantom));
  assert.ok(closedByNextRun(phantom));
  const byNext = run("b", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-15" });
  assert.ok(!isVoidRun(byNext) && closedByNextRun(byNext));
  const real = run("c", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-02", outcome: { note: "" } });
  assert.ok(!isVoidRun(real) && !closedByNextRun(real));
  assert.ok(!closedByNextRun(run("d", {})));
  // A harvest typed before the flip went through Record the harvest: no days, but a harvest.
  const typed = run("t", { flipDate: "2026-12-03", status: "harvested", harvestedOn: "2026-10-29", outcome: { dryGrams: 30000, note: "" } });
  assert.ok(isVoidRun(typed) && !isPhantomRun(typed));
  assert.ok(isPhantomRun(phantom));
});

test("the run page names a double press only when the dates are the ones it left", () => {
  const phantom = run("ghost", { flipDate: "2026-11-23", status: "harvested", harvestedOn: "2026-11-22" });
  assert.equal(
    runNote(phantom, { today: TODAY, removable: true }),
    "This run was closed the day before its own flip, so it has no days. A double press on Start the run used to leave a run like this. It holds nothing, so it can be removed under Correct this run."
  );
  const typed = run("t", { flipDate: "2026-12-03", status: "harvested", harvestedOn: "2026-10-29", outcome: { dryGrams: 30000, note: "" } });
  assert.equal(runNote(typed, { today: TODAY }), "Its harvest date, Oct 29, is before its flip, Dec 3, so it has no days. Either date can be corrected under Correct this run.");
  assert.match(runNote(typed, { today: TODAY, removable: true })!, /under Correct this run\. The run holds nothing, so it can also be removed there\.$/);
  const byNext = run("b", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-15" });
  assert.match(runNote(byNext, { today: TODAY })!, /^This run was closed when the next run in the room was started/);
  assert.equal(runNote(run("real", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-02", outcome: { note: "" } })), null);
  assert.equal(runNote(run("on", {})), null);
});

test("a run can be removed only while it holds nothing a person recorded", () => {
  assert.ok(holdsNothing(run("a", {}), 0));
  assert.ok(!holdsNothing(run("a", {}), 1));
  assert.ok(!holdsNothing(run("w", { status: "harvested", harvestedOn: "2026-11-27", outcome: { dryGrams: 900 } }), 0));
  assert.ok(!holdsNothing(run("n", { status: "harvested", harvestedOn: "2026-11-27", outcome: { note: "Weighed dry on the 27th." } }), 0));
  assert.ok(holdsNothing(run("e", { status: "harvested", harvestedOn: "2026-11-27", outcome: { note: "" } }), 0));
  assert.match(runErrText("kept")!, /dry weight or note/);
});

test("removing the run a stale tab started puts the run it closed back on", () => {
  // Tab B Cut was on from Nov 20. A tab drawn before it was started pressed Start for Nov 25, which closed Tab B the day before.
  const tabB = run("b", { genetic: "Tab B Cut", flipDate: "2026-11-20", status: "harvested", harvestedOn: "2026-11-24", plannedHarvest: "2027-01-21" });
  const tabA = run("a", { genetic: "Tab A Cut", flipDate: "2026-11-25" });
  const back = reopenable(tabA, [tabB], TODAY);
  assert.equal(back?.id, "b");
  assert.equal(back?.status, "active");
  assert.ok(back && !("harvestedOn" in back));
  assert.equal(back?.plannedHarvest, "2027-01-21");
  assert.equal(closerOf(tabB, [tabA])?.id, "a");
  // The other half of a double press has the same flip and stays closed.
  const twin = run("v1", { flipDate: "2026-11-25", status: "harvested", harvestedOn: "2026-11-24" });
  assert.equal(reopenable(tabA, [twin], TODAY), null);
  assert.equal(closerOf(twin, [tabA]), null);
  // A run that was really harvested, or one closed on another day, is not touched.
  assert.equal(reopenable(tabA, [{ ...tabB, outcome: { note: "" } }], TODAY), null);
  assert.equal(reopenable(tabA, [{ ...tabB, harvestedOn: "2026-11-23" }], TODAY), null);
  // Nor is one whose days would now run into another run of the room.
  const later = run("c", { flipDate: "2026-11-22", status: "harvested", harvestedOn: "2026-11-23", outcome: { note: "" } });
  assert.equal(reopenable(tabA, [tabB, later], TODAY), null);
  // Only a run that is on can have closed one by starting.
  assert.equal(reopenable({ ...tabA, status: "harvested", harvestedOn: "2026-11-26" }, [tabB], TODAY), null);
});

test("the quarter tiles leave out double presses, and a run closed by the next start adds no days in flower", () => {
  const q = quarterOf("2026-11-01");
  const cycles: Cycle[] = [
    run("real", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-02", outcome: { dryGrams: 32000, note: "" } }),
    run("ghost", { flipDate: "2026-11-23", status: "harvested", harvestedOn: "2026-11-22" }),
    run("bynext", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-15" }),
  ];
  const k = quarterKpis(cycles, [room], q);
  assert.equal(k.harvests, 2);
  assert.equal(k.daysInFlower, 63);
  assert.equal(k.gPerSqft, 50);
  assert.equal(k.weighed, 1);
  // A harvest typed before its flip is still a harvest, and its weight counts. It adds no days.
  const typed = run("typed", { flipDate: "2026-11-28", status: "harvested", harvestedOn: "2026-11-01", outcome: { dryGrams: 25600, note: "" } });
  const t = quarterKpis([...cycles, typed], [room], q);
  assert.equal(t.harvests, 3);
  assert.equal(t.weighed, 2);
  assert.equal(t.gPerSqft, 45);
  assert.equal(t.daysInFlower, 63);
});

test("a run's length is its own planned harvest, else the room's flower days", () => {
  const long = run("l", { flipDate: "2026-09-28", plannedHarvest: "2026-12-13" });
  assert.equal(runDays(room, long), 77);
  assert.equal(runDays(room, run("n", { plannedHarvest: undefined })), 63);
  const t = timeline(room, long, TODAY);
  assert.equal(t.day, 62);
  assert.equal(t.total, 77);
  assert.equal(t.harvestOn, "2026-12-13");
  assert.equal(t.over, 0);
  // A run planned short reads past its harvest with the bar full, never "Day 58 of 63" with the harvest behind it.
  const short = timeline(room, run("s", { flipDate: "2026-10-02", plannedHarvest: "2026-11-26" }), TODAY);
  assert.equal(short.total, 56);
  assert.equal(short.day, 58);
  assert.equal(short.over, 2);
  assert.equal(short.frac, 1);
  // A planned harvest stored before its flip (accepted before 2026-11-28) reads as none: day 6 of 63, not of 1.
  const backwards = run("b", { flipDate: "2026-11-23", plannedHarvest: "2026-11-18" });
  assert.equal(ownHarvest(backwards), undefined);
  assert.equal(runDays(room, backwards), 63);
  const bt = timeline(room, backwards, TODAY);
  assert.deepEqual([bt.day, bt.total, bt.harvestOn, bt.over], [6, 63, "2027-01-24", 0]);
  assert.equal(runDays(room, run("same", { flipDate: "2026-11-23", plannedHarvest: "2026-11-23" })), 63);
});

test("a late flip claims its first days from the run before, with its own flower days", () => {
  const old = run("old", { flipDate: "2026-09-19", status: "harvested", harvestedOn: "2026-11-22", outcome: { note: "" } });
  const next = run("new", { flipDate: "2026-11-23" });
  const entries = [
    entry("2026-11-20", { cycleId: "old", dayOfFlower: 63 }),
    entry("2026-11-23", { cycleId: "old", dayOfFlower: 66 }),
    entry("2026-11-24", { cycleId: "old", dayOfFlower: 67 }),
    entry("2026-11-25", {}),
  ];
  // A run started before 2026-11-28 shows the two days filed under the run before, so its page can offer to bring them.
  assert.deepEqual(strays(entries, next, TODAY, [old]).map((c) => c.day), ["2026-11-23", "2026-11-24"]);
  const moved = refile(entries, next, TODAY);
  assert.deepEqual(
    moved.map((c) => [c.day, c.cycleId, c.dayOfFlower]),
    [
      ["2026-11-23", "new", 1],
      ["2026-11-24", "new", 2],
      ["2026-11-25", "new", 3],
    ]
  );
  // The run before keeps its own day, and its page no longer reads days 66 and 67.
  const after = entries.map((c) => moved.find((m) => m.id === c.id) ?? c);
  assert.deepEqual(runReadings(after, old).map((r) => r.day), [63]);
  assert.deepEqual(runReadings(after, next).map((r) => r.day), [1, 2, 3]);
  // Refiling twice changes nothing more, and nothing is left to offer.
  assert.deepEqual(refile(after, next, TODAY), []);
  assert.deepEqual(strays(after, next, TODAY, [old]), []);
});

test("a flip corrected later lets go of the days before it, and a corrected flip renumbers the rest", () => {
  const r = run("r", { flipDate: "2026-11-25" });
  const entries = [entry("2026-11-23", { cycleId: "r", dayOfFlower: 1 }), entry("2026-11-24", { cycleId: "r", dayOfFlower: 2 }), entry("2026-11-26", { cycleId: "r", dayOfFlower: 4 })];
  const moved = refile(entries, r, TODAY);
  assert.equal(moved.length, 3);
  assert.ok(!("cycleId" in moved[0]) && !("dayOfFlower" in moved[0]));
  assert.equal(moved[2].dayOfFlower, 2);
  // An entry after a finished run's harvest keeps the run's id (README, 2026-11-28) and is renumbered from the flip.
  const done = run("d", { flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-10-31", outcome: { note: "" } });
  const late = refile([entry("2026-11-02", { cycleId: "d", dayOfFlower: 70 })], done, TODAY);
  assert.deepEqual(late.map((c) => [c.cycleId, c.dayOfFlower]), [["d", 63]]);
  // Another room's entries are never touched.
  assert.deepEqual(refile([{ ...entry("2026-11-26"), roomId: "r2" }], r, TODAY), []);
});

test("the day one run was cut and the next flipped stays with the new run, whichever run is corrected", () => {
  // The review's case: harvest recorded for Nov 22, the next run flipped the same day.
  const old = run("old", { flipDate: "2026-09-21", status: "harvested", harvestedOn: "2026-11-22", outcome: { note: "" } });
  const next = run("new", { flipDate: "2026-11-22" });
  assert.equal(checkRun(next, TODAY, [old]), null);
  let entries = [entry("2026-11-21", { cycleId: "old", dayOfFlower: 62 }), entry("2026-11-22", { cycleId: "old", dayOfFlower: 63 }), entry("2026-11-23", { cycleId: "new", dayOfFlower: 2 })];
  const apply = (moved: Checkin[]) => (entries = entries.map((c) => moved.find((m) => m.id === c.id) ?? c));
  assert.equal(ownerOf([old, next], "2026-11-22", TODAY)?.id, "new");
  assert.equal(ownerOf([old, next], "2026-11-21", TODAY)?.id, "old");
  assert.equal(ownerOf([old, next], "2026-09-20", TODAY), undefined);
  // Start the run claims it.
  apply(refile(entries, next, TODAY, [old]));
  assert.deepEqual(runReadings(entries, next).map((r) => r.day), [1, 2]);
  assert.deepEqual(runReadings(entries, old).map((r) => r.day), [62]);
  // A dry weight a week later does not move the run's days, so nothing is refiled; and refiling the
  // run that was cut, as a corrected flip would, still leaves the shared day with the new run.
  const weighed = { ...old, outcome: { dryGrams: 24000, note: "" } };
  assert.ok(sameDays(old, weighed));
  assert.deepEqual(refile(entries, { ...old, flipDate: "2026-09-20" }, TODAY, [next]).map((c) => c.day), ["2026-11-21"]);
  apply(refile(entries, { ...old, flipDate: "2026-09-20" }, TODAY, [next]));
  assert.deepEqual(runReadings(entries, next).map((r) => r.day), [1, 2]);
  // Refiling the new run again changes nothing.
  assert.deepEqual(refile(entries, next, TODAY, [old]), []);
});

test("an entry filed under a run on a day another run holds goes to that run", () => {
  const old = run("old", { flipDate: "2026-09-21", status: "harvested", harvestedOn: "2026-11-22", outcome: { note: "" } });
  // The new run's flip is corrected two days later: its first two days are the old run's harvest day and a day no run holds.
  const moved = run("new", { flipDate: "2026-11-24" });
  const entries = [entry("2026-11-22", { cycleId: "new", dayOfFlower: 1 }), entry("2026-11-23", { cycleId: "new", dayOfFlower: 2 }), entry("2026-11-24", { cycleId: "new", dayOfFlower: 3 })];
  assert.deepEqual(
    refile(entries, moved, TODAY, [old]).map((c) => [c.day, c.cycleId, c.dayOfFlower]),
    [
      ["2026-11-22", "old", 63],
      ["2026-11-23", undefined, undefined],
      ["2026-11-24", "new", 1],
    ]
  );
  // An entry under another run on a day this run does not hold is not this run's to move.
  assert.deepEqual(refile([entry("2026-11-20", { cycleId: "old", dayOfFlower: 61 })], moved, TODAY, [old]), []);
  // sameDays: a planned harvest is not a day the run holds; a flip or a harvest date is.
  assert.ok(sameDays(moved, { ...moved, plannedHarvest: "2027-02-01" }));
  assert.ok(!sameDays(moved, { ...moved, flipDate: "2026-11-25" }));
  assert.ok(!sameDays(old, { ...old, harvestedOn: "2026-11-21" }));
  assert.ok(!sameDays(moved, { ...moved, status: "harvested", harvestedOn: TODAY }));
});

test("a correction that keeps a run's days is not refused for another run's dates", () => {
  // A stale close on the old code moved this run's harvest to today, into the run that is on.
  const staleEnded = run("se", { flipDate: "2026-09-19", status: "harvested", harvestedOn: "2026-11-28", outcome: { note: "" } });
  const on = run("on", { flipDate: "2026-11-22" });
  // The run that is on keeps its days when only its genetic changes, so the other run's overlap is not held against it.
  const renamed: Cycle = { ...on, genetic: "Gelato" };
  assert.ok(sameDays(on, renamed));
  assert.equal(checkRun(renamed, TODAY, []), null);
  // Judged against the room's other runs it would be refused, which is what saveRun no longer does when the days are kept.
  assert.equal(checkRun(renamed, TODAY, [staleEnded])?.err, "overlap");
  // The run that holds the wrong date is still refused when its days are judged, beside its harvest box.
  assert.deepEqual(checkRun({ ...staleEnded, harvestedOn: "2026-11-27" }, TODAY, [on]), { err: "overlap", field: "harvestedOn", with: "on" });
  assert.equal(checkRun({ ...staleEnded, harvestedOn: "2026-11-21" }, TODAY, [on]), null);
});

test("a finished run is judged by the targets it ended with, and a run that kept none by today's", () => {
  const ended = run("e", { status: "harvested", harvestedOn: "2026-11-22", targets: { ...room.targets, feedEc: [2.8, 3.2] } });
  assert.deepEqual(withRunTargets(room, ended).targets.feedEc, [2.8, 3.2]);
  assert.equal(withRunTargets(room, run("o", { status: "harvested", harvestedOn: "2026-11-22" })), room);
  assert.equal(withRunTargets(room, run("a", { targets: { ...room.targets, feedEc: [1, 2] } })), room);
  const rs = runReadings([entry("2026-11-24", { cycleId: "e", feedEc: 3 })], ended);
  const feed = ecSeries(rs, withRunTargets(room, ended))[1];
  assert.deepEqual(feed.band, [2.8, 3.2]);
});

test("weeks of a run fold newest first, newest day first inside each", () => {
  const r = run("w", { flipDate: "2026-11-01" });
  const rs = runReadings(["2026-11-01", "2026-11-07", "2026-11-08", "2026-11-20"].map((d) => entry(d, { cycleId: "w" })), r);
  const weeks = byWeek(rs);
  assert.deepEqual(weeks.map((w) => [w.week, w.from, w.to, w.rows.map((x) => x.day)]), [
    [3, 15, 21, [20]],
    [2, 8, 14, [8]],
    [1, 1, 7, [7, 1]],
  ]);
});

test("refusals read as sentences, and name the run a date ran into", () => {
  const other = run("o", { genetic: "Gelato 41", flipDate: "2026-09-01", status: "harvested", harvestedOn: "2026-11-22" });
  assert.equal(runErrText("overlap", { other, today: TODAY }), "Those dates run into Gelato 41, Sep 1 to Nov 22, in this room.");
  assert.equal(runErrText("closed", { run: other, today: TODAY }), "This run was already closed on Nov 22. Nothing was changed.");
  // The typing is put back by KeepTyped, so the refusal asks for a check rather than saying the form shows the stored run.
  assert.equal(runErrText("changed", { run: other }), "This run was closed after the page was opened, so nothing was saved. Check each box before you save again.");
  assert.match(runErrText("changed", { run: run("back", {}) })!, /^This run was put back on after the page was opened/);
  assert.equal(runErrText("date"), null);
  assert.equal(runErrText(undefined), null);
});

test("the CSV has a row per entry, a column per reading, local times, and no formulas", () => {
  const r = run("c", { genetic: "Gelato 41", flipDate: "2026-11-23" });
  const rows = runReadings(
    [
      entry("2026-11-24", { cycleId: "c", at: Date.UTC(2026, 10, 24, 19, 5), tempF: 79, rh: 55, feedEc: 3, runoffPct: 14.2857, zones: [{ zone: 1, source: "plant", n: 1, ec: 4.1, ph: 6, ml: 220 }, { zone: 2, source: "row", n: 0, ec: 4.4 }], observations: '=HYPERLINK("x"), "fine"' }),
      entry("2026-11-23", { cycleId: "c", at: Date.UTC(2026, 10, 23, 14, 0), tempF: 78, submittedBy: "rgs" }),
    ],
    r
  );
  const csv = runCsv({ room, cycle: r, rows, timezone: "America/Detroit" });
  assert.ok(csv.startsWith("﻿"));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines.length, 3);
  const head = lines[0].split(",");
  assert.deepEqual(head.slice(0, 6), ["Day", "Flower day", "Entered", "Entered by", "Temp °F", "RH %"]);
  assert.ok(head.includes("Zone 1 plant A EC") && head.includes("Zone 2 whole row EC"));
  assert.ok(!head.includes("Zone 1 plant B EC"));
  // Oldest first, with the time on the facility's clock.
  assert.ok(lines[1].startsWith("2026-11-23,1,2026-11-23 09:00,consultant,78,"));
  assert.ok(lines[2].startsWith("2026-11-24,2,2026-11-24 14:05,grower,79,55,"));
  assert.ok(lines[2].includes(",14.3,"));
  assert.ok(lines[2].includes(`"'=HYPERLINK(""x""), ""fine"""`));
  assert.equal(csvCell("-1"), "'-1");
  assert.equal(csvCell(-1), "-1");
  assert.equal(csvCell("@SUM"), "'@SUM");
  assert.equal(csvCell(undefined), "");
  assert.equal(csvName(room, r), "flower-01-gelato-41-2026-11-23.csv");
});
