import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateRoom, facilitySummary, readingMarks, roomState, summarize, type RoomState } from "../rules";
import { isCurrent, lastDueDay, nowOf, runEntries, runStart } from "../now";
import { roomBoard, uploadDays } from "../roomboard";
import { DEFAULT_TASKS, taskStates, tickKey } from "../tasks";
import type { CalEvent, Checkin, Cycle, Room } from "../types";

/**
 * 2026-11-28: flags, freshness and the checklist tell the truth. A reading
 * belongs to the room's current run and is current only from the last day an
 * entry was due; every missed weekday counts on its own; nothing before a run
 * is missed; the consultant's own items are not the grower's.
 *
 * 2026-11-28 is a Saturday, 11-23 a Monday, 11-30 a Monday.
 */

const room: Room = {
  id: "r1",
  facilityId: "f1",
  name: "Flower A",
  kind: "flower",
  fixtureModel: "",
  fixtureCount: 24,
  canopySqft: 400,
  substrate: "Rockwool",
  containerGal: 1.6,
  plantsPerLight: 10,
  emittersPerPlant: 2,
  emitterGph: 0.5,
  vegDays: 21,
  flowerDays: 63,
  hvac: "",
  dehu: "",
  controller: "",
  sensorPlatform: "",
  genetics: "",
  feedZones: 2,
  targets: { tempF: [76, 82], rh: [55, 65], runoffPct: [10, 20], runoffEcMax: 3.0, feedEc: [2.8, 3.2] },
  createdAt: Date.parse("2026-10-01T17:00:00Z"),
};
const run: Cycle = { id: "c1", facilityId: "f1", roomId: "r1", genetic: "GMO", flipDate: "2026-10-20", status: "active", createdAt: Date.parse("2026-10-20T17:00:00Z") };
/** An entry in run c1, another run's (`cycleId`), or none (null: saved before entries carried a run id). */
const ci = (day: string, extra: Partial<Checkin> = {}, cycleId: string | null = "c1"): Checkin => ({ id: `k${day}`, facilityId: "f1", roomId: "r1", cycleId: cycleId ?? undefined, at: Date.parse(`${day}T17:00:00Z`), day, observations: "", submittedBy: "client", ...extra });
const weekdays = (days: string[], extra: Partial<Checkin> = {}) => days.map((d) => ci(d, extra));
const TZ = "America/Detroit";

test("freshness: the last day an entry was due is the last weekday before today", () => {
  assert.equal(lastDueDay("2026-11-24"), "2026-11-23"); // Tuesday: Monday
  assert.equal(lastDueDay("2026-11-28"), "2026-11-27"); // Saturday: Friday
  assert.equal(lastDueDay("2026-11-29"), "2026-11-27"); // Sunday: Friday
  assert.equal(lastDueDay("2026-11-30"), "2026-11-27"); // Monday: Friday
  assert.ok(isCurrent("2026-11-27", "2026-11-30"));
  assert.ok(!isCurrent("2026-11-26", "2026-11-30"));
  assert.ok(isCurrent("2026-11-28", "2026-11-28"), "a weekend entry counts");
});

test("freshness: each reading carries its own day, and one older than the last due day is not current", () => {
  // Runoff EC 4.0 on Tue Nov 24, then temperature and RH only to Fri Nov 27.
  const entries = [ci("2026-11-27", { tempF: 79, rh: 60 }), ci("2026-11-25", { tempF: 78, rh: 61 }), ci("2026-11-24", { runoffEc: 4.0, tempF: 80, rh: 62 })];
  const now = nowOf(entries, "2026-11-28");
  assert.deepEqual(now.tempF, { v: 79, day: "2026-11-27", current: true });
  assert.deepEqual(now.runoffEc, { v: 4.0, day: "2026-11-24", current: false });
  assert.equal(now.vpd?.day, "2026-11-27", "VPD from one entry, with its day");
  assert.equal(now.day, "2026-11-27");
});

test("freshness: a reading more than a week before the run's newest entry is no reading, on every screen", () => {
  // Runoff EC on Tue Nov 17, temperature every weekday since: the ring, Home and the table all have no runoff.
  const entries = [...weekdays(["2026-11-27", "2026-11-26", "2026-11-25", "2026-11-24", "2026-11-23", "2026-11-20", "2026-11-19", "2026-11-18"], { tempF: 79, rh: 60 }), ci("2026-11-17", { runoffEc: 4.0 })];
  assert.equal(nowOf(entries, "2026-11-28").runoffEc, undefined);
  assert.equal(nowOf(entries.slice(0, 8), "2026-11-28").runoffEc, undefined, "the dashboard's eight newest say the same");
  assert.deepEqual(roomState(room, run, [], nowOf(entries, "2026-11-28")), { tone: "stale", word: "Partial data" });
  // A room that went quiet: its last entry is the week, and every reading in it is old, with its day.
  const quiet = nowOf([ci("2026-11-20", { runoffEc: 4.0, tempF: 79, rh: 60, feedEc: 3 })], "2026-11-28");
  assert.deepEqual(quiet.runoffEc, { v: 4.0, day: "2026-11-20", current: false });
});

test("run: a flower room reads only its current run, and a room with no run reads nothing", () => {
  const all = [ci("2026-11-27", { tempF: 79 }), ci("2026-11-25", { tempF: 70 }, null), ci("2026-10-19", { tempF: 90 }, null), ci("2026-09-30", { runoffEc: 6 }, "c-old")];
  assert.deepEqual(runEntries(room, run, all).map((c) => c.day), ["2026-11-27", "2026-11-25"], "this run's id, or no id from the flip on");
  assert.deepEqual(runEntries(room, null, all), []);
  assert.deepEqual(runEntries(room, { ...run, status: "harvested" }, all), []);
  assert.equal(runEntries({ kind: "veg" }, null, all).length, 4, "veg rooms have no runs and keep every entry");
});

test("run start: the flip, or the day the run or room was added when that came later, on the facility's clock", () => {
  assert.equal(runStart(room, run, TZ), "2026-10-20");
  // Recorded mid-flower at onboarding: the weeks before it are owed nothing.
  assert.equal(runStart(room, { flipDate: "2026-11-02", createdAt: Date.parse("2026-11-20T17:00:00Z") }, TZ), "2026-11-20");
  // Added at 11:30 PM in Detroit on Friday, which is already Saturday in UTC.
  const late = { flipDate: "2026-11-02", createdAt: Date.parse("2026-11-28T04:30:00Z") };
  assert.equal(runStart(room, late, TZ), "2026-11-27");
  assert.equal(runStart(room, late), "2026-11-28");
});

test("rules: a room emptied in October has no flags in November, and does not count as on target", () => {
  const old = [ci("2026-09-30", { runoffEc: 6.0, tempF: 84, rh: 70, runoffPct: 28 }, "c-old")];
  const flags = evaluateRoom({ room, cycle: null, checkins: old, events: [], today: "2026-11-28", timeZone: TZ });
  assert.deepEqual(flags, []);
  const now = nowOf(runEntries(room, null, old), "2026-11-28");
  assert.deepEqual(roomState(room, null, flags, now), { tone: "none", word: "No run" });
});

test("rules: a new run opens clean, owes nothing on its first day, and nothing before its flip", () => {
  const old = weekdays(["2026-11-06", "2026-11-05"], { runoffEc: 7.2, tempF: 79, rh: 60 }).map((c) => ({ ...c, cycleId: "c-old" }));
  const fresh: Cycle = { ...run, id: "c-new", flipDate: "2026-11-28", createdAt: Date.parse("2026-11-28T15:00:00Z") };
  const flags = evaluateRoom({ room, cycle: fresh, checkins: old, events: [], today: "2026-11-28", timeZone: TZ });
  assert.deepEqual(flags, [], "no 'No entry for 15 weekdays', no runoff EC from the old run");
  const now = nowOf(runEntries(room, fresh, old), "2026-11-28");
  assert.equal(now.runoffEc, undefined);
  assert.deepEqual(roomState(room, fresh, flags, now), { tone: "none", word: "Nothing due yet" });
  // The same run on Monday, still with nothing entered: Saturday and Sunday are not owed.
  assert.deepEqual(evaluateRoom({ room, cycle: fresh, checkins: [], events: [], today: "2026-11-30", timeZone: TZ }), []);
  // Flipped Thursday, nothing entered by Monday: Thursday and Friday are missed, and the text says when the first was due.
  const thu: Cycle = { ...run, flipDate: "2026-11-26", createdAt: Date.parse("2026-11-26T15:00:00Z") };
  const none = evaluateRoom({ room, cycle: thu, checkins: [], events: [], today: "2026-11-30", timeZone: TZ });
  assert.equal(none[0].code, "no-checkin");
  assert.deepEqual(none[0].days, ["2026-11-26", "2026-11-27"]);
  assert.equal(none[0].text, "No entry yet in this run. The first was due Thu, Nov 26.");
  assert.equal(none[0].day, "2026-11-26");
});

test("rules: a later entry never erases a weekday missed before it", () => {
  // Entries on Mon Nov 16 and Fri Nov 27 only. Saturday morning.
  const two = [ci("2026-11-27", { tempF: 79, rh: 60 }), ci("2026-11-16", { runoffEc: 5.5, tempF: 79, rh: 60 })];
  const flags = evaluateRoom({ room, cycle: run, checkins: two, events: [], today: "2026-11-28", timeZone: TZ });
  const missed = flags.find((f) => f.code === "missed-day")!;
  assert.equal(missed.severity, "missing");
  assert.deepEqual(missed.days, ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26"]);
  assert.equal(missed.text, "No entry on Monday, Tuesday, Wednesday and Thursday.");
  assert.equal(missed.day, "2026-11-23", "the flag points at the first day missed");
  assert.equal(summarize(["r1"], flags).missing, 1, "the consultant home counts it as missing");
  assert.equal(roomState(room, run, flags, nowOf(two, "2026-11-28")).word, "4 weekdays missed");
  // Filling the days back in clears it.
  const filled = [...two, ...weekdays(["2026-11-26", "2026-11-25", "2026-11-24", "2026-11-23"], { tempF: 79, rh: 60 })].sort((a, b) => b.day.localeCompare(a.day));
  assert.equal(evaluateRoom({ room, cycle: run, checkins: filled, events: [], today: "2026-11-28", timeZone: TZ }).filter((f) => f.severity === "missing").length, 0);
});

test("rules: the silence after the newest entry keeps its old wording, and names the first day missed", () => {
  const flags = evaluateRoom({ room, cycle: run, checkins: weekdays(["2026-11-20", "2026-11-19", "2026-11-18", "2026-11-17", "2026-11-16"], { tempF: 79, rh: 60 }), events: [], today: "2026-11-28", timeZone: TZ });
  const stale = flags.find((f) => f.code === "stale")!;
  assert.equal(stale.text, "No entry for 5 weekdays. The last one was Fri, Nov 20.");
  assert.equal(stale.day, "2026-11-23");
  assert.equal(flags.filter((f) => f.severity === "missing").length, 1, "a gap is not counted twice as holes");
});

test("rules: a reading flagged from an older day says how old it is", () => {
  // Runoff EC over the ceiling on Wednesday, then Thursday and Friday without runoff. Monday morning.
  const entries = [ci("2026-11-27", { tempF: 79, rh: 60 }), ci("2026-11-26", { tempF: 79, rh: 60 }), ci("2026-11-25", { runoffEc: 4.1, tempF: 79, rh: 60 }), ...weekdays(["2026-11-24", "2026-11-23"], { tempF: 79, rh: 60 })];
  const flags = evaluateRoom({ room, cycle: run, checkins: entries, events: [], today: "2026-11-30", timeZone: TZ });
  const ec = flags.find((f) => f.code === "runoff-ec")!;
  assert.equal(ec.text, "Runoff EC 4.1 above the room's 3 ceiling, from Wed Nov 25.");
  const now = nowOf(entries, "2026-11-30");
  assert.equal(now.runoffEc?.current, false, "and the ring and the table draw it as old");
  assert.deepEqual(roomState(room, run, flags, now), { tone: "warn", word: "Out of range" });
  // On Thursday, Wednesday's reading is current, and its flag carries no date.
  const thu = evaluateRoom({ room, cycle: run, checkins: entries.slice(2), events: [], today: "2026-11-26", timeZone: TZ }).find((f) => f.code === "runoff-ec")!;
  assert.equal(thu.text, "Runoff EC 4.1 above the room's 3 ceiling.");
});

test("rules: drift compares this run only", () => {
  const entries = [ci("2026-11-27", { runoffPct: 19 }), ...[["2026-11-26", 11], ["2026-11-25", 12], ["2026-11-24", 13]].map(([d, p]) => ci(d as string, { runoffPct: p as number }, "c-old"))];
  const flags = evaluateRoom({ room, cycle: { ...run, flipDate: "2026-11-27", createdAt: Date.parse("2026-11-27T15:00:00Z") }, checkins: entries, events: [], today: "2026-11-28", timeZone: TZ });
  assert.equal(flags.find((f) => f.code === "runoff-drift"), undefined);
});

test("rules: the consultant's own late item does not flag the grower's room", () => {
  const ev = (owner: "client" | "rgs"): CalEvent => ({ id: `e-${owner}`, facilityId: "f1", roomId: "r1", date: "2026-11-27", title: "Review the substrate EC trend", kind: "task", owner, source: "manual", createdBy: "rgs", createdAt: 0 });
  const entries = weekdays(["2026-11-27", "2026-11-26", "2026-11-25", "2026-11-24", "2026-11-23"], { tempF: 79, rh: 60 });
  const mine = evaluateRoom({ room, cycle: run, checkins: entries, events: [ev("rgs")], today: "2026-11-28", timeZone: TZ });
  assert.equal(mine.find((f) => f.code === "overdue"), undefined);
  const theirs = evaluateRoom({ room, cycle: run, checkins: entries, events: [ev("client")], today: "2026-11-28", timeZone: TZ });
  assert.equal(theirs.find((f) => f.code === "overdue")?.text, '"Review the substrate EC trend" was due 1 day ago.');
  assert.deepEqual(roomState(room, run, theirs, nowOf(entries, "2026-11-28")), { tone: "warn", word: "Task overdue" });
});

test("room status: in range only when every key reading is current", () => {
  const full = { tempF: 79, rh: 60, feedEc: 3.0, runoffEc: 2.5 };
  const days = ["2026-11-27", "2026-11-26", "2026-11-25", "2026-11-24", "2026-11-23"];
  const all = weekdays(days, full);
  assert.deepEqual(roomState(room, run, [], nowOf(all, "2026-11-28")), { tone: "ok", word: "In range" });
  // Friday's entry without runoff: the runoff shown is Thursday's.
  const dropped = [ci("2026-11-27", { tempF: 79, rh: 60, feedEc: 3.0 }), ...weekdays(days.slice(1), full)];
  assert.deepEqual(roomState(room, run, [], nowOf(dropped, "2026-11-28")), { tone: "stale", word: "Old reading" });
  assert.deepEqual(roomState({ ...room, kind: "veg" }, null, [], nowOf([], "2026-11-28")), { tone: "none", word: "Advisory" });
  // The consultant home counts a room whose readings are not current as needing a look, never on target.
  assert.deepEqual(summarize(["r1", "r2"], [], ["r2"]), { rooms: 2, onTarget: 1, flagged: 1, missing: 0 });
});

/* ------------------------------ Home's marks ------------------------------ */

const WEEK = ["2026-11-27", "2026-11-26", "2026-11-25", "2026-11-24", "2026-11-23"];
const FULL = { tempF: 79, rh: 60, feedEc: 3.0, runoffEc: 2.5, co2: 1100 };
const marksOf = (r: Room, entries: Checkin[], today = "2026-11-28", cycle: Cycle | null = run) => {
  const flags = evaluateRoom({ room: r, cycle, checkins: entries, events: [], today, timeZone: TZ });
  const now = nowOf(runEntries(r, cycle, entries), today);
  return { marks: Object.fromEntries(readingMarks(r, cycle, flags, now).map((m) => [m.name, m])), flags, state: roomState(r, cycle, flags, now) };
};

test("marks: never green while a flag of the group stands, from whatever day its reading is", () => {
  const co2Room = { ...room, targets: { ...room.targets, co2: [1000, 1300] as [number, number] } };
  // CO2 1500 on Thursday; Friday's entry has everything but CO2. Saturday.
  const entries = [ci("2026-11-27", { ...FULL, co2: undefined }), ci("2026-11-26", { ...FULL, co2: 1500 }), ...weekdays(WEEK.slice(2), FULL)];
  const { marks, flags, state } = marksOf(co2Room, entries);
  assert.equal(flags.find((f) => f.code === "co2")?.text, "CO₂ 1500 ppm against 1000 to 1300, from Thu Nov 26.");
  assert.equal(marks.Environment.tone, "warn", "it was green over that line");
  assert.equal(state.tone, "warn", "and it agrees with the room's status");
  assert.equal(marks.Feed.tone, "ok");
  // Runoff 28% on Thursday, Friday's runoff EC with no volume, so no percentage.
  const pct = [ci("2026-11-27", FULL), ci("2026-11-26", { ...FULL, runoffPct: 28 }), ...weekdays(WEEK.slice(2), { ...FULL, runoffPct: 15 })];
  assert.equal(marksOf(room, pct).marks.Runoff.tone, "warn");
  // A current reading flagged today is out of range too, as before.
  assert.equal(marksOf(room, [ci("2026-11-27", { ...FULL, tempF: 90 }), ...weekdays(WEEK.slice(1), FULL)]).marks.Environment.tone, "warn");
});

test("marks: in range, old with its day, no data and nothing to judge", () => {
  assert.deepEqual(marksOf(room, weekdays(WEEK, FULL)).marks.Environment, { name: "Environment", tone: "ok" });
  // Friday without feed EC: Thursday's is shown as old, with its day.
  const noFeed = [ci("2026-11-27", { ...FULL, feedEc: undefined }), ...weekdays(WEEK.slice(1), FULL)];
  assert.deepEqual(marksOf(room, noFeed).marks.Feed, { name: "Feed", tone: "stale", day: "2026-11-26" });
  // Entries this run with no runoff at all: no data.
  assert.equal(marksOf(room, weekdays(WEEK, { tempF: 79, rh: 60 })).marks.Runoff.tone, "miss");
  // A run flipped this morning, nothing entered: nothing to judge yet, not "no data".
  const fresh: Cycle = { ...run, flipDate: "2026-11-28", createdAt: Date.parse("2026-11-28T15:00:00Z") };
  assert.equal(marksOf(room, [], "2026-11-28", fresh).marks.Environment.tone, "none");
  // No run: nothing to judge.
  assert.equal(marksOf(room, [ci("2026-11-27", FULL)], "2026-11-28", null).marks.Feed.tone, "none");
});

test("marks and status: a runoff handed in as the sheet photo is handed in, with nothing to judge", () => {
  const sheet = "https://127.0.0.1:4804/x/sheet.jpg";
  const viaSheet = weekdays(WEEK, { tempF: 79, rh: 60, feedEc: 3.0, sheetUrl: sheet });
  const a = marksOf(room, viaSheet);
  assert.deepEqual(a.marks.Runoff, { name: "Runoff", tone: "none", sheet: true }, "not pink 'no data'");
  assert.deepEqual(a.state, { tone: "ok", word: "In range" }, "it read Partial data, and counted in Attention, every day");
  // The last sheet on Wednesday, every weekday entered since without one: old, with its day.
  const typed = { tempF: 79, rh: 60, feedEc: 3.0 };
  const old = [ci("2026-11-27", typed), ci("2026-11-26", typed), ci("2026-11-25", { ...typed, sheetUrl: sheet }), ci("2026-11-24", typed), ci("2026-11-23", typed)];
  const b = marksOf(room, old);
  assert.deepEqual(b.marks.Runoff, { name: "Runoff", tone: "stale", day: "2026-11-25", sheet: true });
  assert.equal(b.state.word, "Old reading");
  // A veg room has no runoff line to hand in: a sheet photo alone is nothing to report.
  assert.deepEqual(roomState({ ...room, kind: "veg" }, null, [], nowOf([ci("2026-11-27", { sheetUrl: sheet }, null)], "2026-11-28")), { tone: "none", word: "Advisory" });
  // A typed runoff EC from the same day as the sheet is the reading; the sheet adds nothing to judge.
  const both = weekdays(WEEK, { ...FULL, sheetUrl: sheet });
  assert.equal(nowOf(both, "2026-11-28").sheet, undefined);
  assert.deepEqual(marksOf(room, both).marks.Runoff, { name: "Runoff", tone: "ok" });
});

test("consultant home: only rooms in range are on target; idle and waiting rooms are named, not counted", () => {
  const r = (id: string, kind: Room["kind"] = "flower"): Room => ({ ...room, id, name: id, kind });
  const rooms = [r("ok"), r("fresh"), r("idle"), r("veg", "veg"), r("late")];
  const states = new Map<string, RoomState>([
    ["ok", { tone: "ok", word: "In range" }],
    ["fresh", { tone: "none", word: "Nothing due yet" }],
    ["idle", { tone: "none", word: "No run" }],
    ["veg", { tone: "ok", word: "In range" }],
    ["late", { tone: "stale", word: "Old reading" }],
  ]);
  const running = (id: string) => ["ok", "fresh", "late"].includes(id);
  const s = facilitySummary(rooms, running, states, []);
  assert.deepEqual(s.summary, { rooms: 2, onTarget: 1, flagged: 1, missing: 0 }, "the run flipped this morning was On target");
  assert.deepEqual(s.waiting.map((x) => x.id), ["fresh"]);
  assert.deepEqual(s.idle.map((x) => x.id), ["idle"]);
  // A facility whose only run started this morning: nothing on target, nothing behind.
  assert.deepEqual(facilitySummary([r("fresh")], () => true, states, []).summary, { rooms: 0, onTarget: 0, flagged: 0, missing: 0 });
  // A veg room in range never counts: two idle flower rooms and a veg room are not on target.
  assert.equal(facilitySummary([r("idle"), r("veg", "veg")], () => false, states, []).summary.onTarget, 0);
});

/* ------------------------------ the week board ------------------------------ */

const board = (over: Partial<Parameters<typeof roomBoard>[0]> = {}) =>
  roomBoard({ room, cycle: run, tasks: DEFAULT_TASKS, entries: [], tickIds: new Set(), uploads: [], assigned: [], today: "2026-11-28", timeZone: TZ, photosOn: true, ...over });
const col = (b: ReturnType<typeof board>, day: string) => b.week.find((c) => c.day === day)!;
const line = (b: ReturnType<typeof board>, day: string, id: string) => col(b, day).states.find((s) => s.task.id === id)!;

test("board: days before a Thursday flip are drawn as before the run, not missed", () => {
  const b = board({ cycle: { ...run, flipDate: "2026-11-26", createdAt: Date.parse("2026-11-26T15:00:00Z") }, entries: weekdays(["2026-11-27", "2026-11-26"], { tempF: 79, rh: 60 }) });
  for (const d of ["2026-11-23", "2026-11-24", "2026-11-25"]) {
    assert.equal(col(b, d).before, true, d);
    assert.equal(col(b, d).states.length, 11, "the column keeps its lines, so the sheet keeps its shape");
    assert.ok(col(b, d).states.every((s) => !s.done));
  }
  assert.equal(col(b, "2026-11-26").before, false);
  assert.equal(col(b, "2026-11-26").entry, true);
  assert.equal(line(b, "2026-11-26", "graphs").done, true);
  assert.equal(col(b, "2026-11-29").future, true);
});

test("board: a day with an entry is never drawn as before the run, even when the run was added later", () => {
  // Flipped Monday, recorded on Wednesday. Monday and Tuesday were entered before the run existed, with no run id.
  const late: Cycle = { ...run, flipDate: "2026-11-23", createdAt: Date.parse("2026-11-25T15:00:00Z") };
  const entries = WEEK.map((d) => ci(d, { tempF: 79, rh: 60 }, d < "2026-11-25" ? null : "c1"));
  const b = board({ cycle: late, entries });
  for (const d of ["2026-11-23", "2026-11-24"]) {
    assert.equal(col(b, d).before, false, d);
    assert.equal(line(b, d, "graphs").done, true, `${d} keeps what its entry ticked`);
  }
  // The rules owe nothing before the run was added, so those days are never missed either.
  assert.equal(evaluateRoom({ room, cycle: late, checkins: entries, events: [], today: "2026-11-28", timeZone: TZ }).filter((f) => f.severity === "missing").length, 0);
  // Without an entry, a day before the run was added is still before it.
  assert.equal(col(board({ cycle: late, entries: entries.filter((e) => e.day !== "2026-11-24") }), "2026-11-24").before, true);
});

test("board: the consultant's own item leaves the grower's assigned line alone", () => {
  const ev = (owner: "client" | "rgs", doneAt?: number): CalEvent => ({ id: `e-${owner}`, facilityId: "f1", roomId: "r1", date: "2026-11-27", title: "Item", kind: "task", owner, source: "manual", createdBy: "rgs", createdAt: 0, doneAt });
  assert.equal(line(board({ assigned: [ev("rgs")] }), "2026-11-27", "assigned").done, true);
  const open = board({ assigned: [ev("client")] });
  assert.equal(line(open, "2026-11-27", "assigned").done, false);
  assert.equal(line(open, "2026-11-26", "assigned").done, true, "not yet dated on the day before");
  // Done on Saturday: Friday stays as it stood on Friday.
  assert.equal(line(board({ assigned: [ev("client", Date.parse("2026-11-28T15:00:00Z"))] }), "2026-11-27", "assigned").done, false);
});

test("board: an export ticks the graphs and dryback lines on every day it holds readings for", () => {
  // Uploaded Saturday, readings Tuesday and Thursday, nothing on Wednesday.
  const days = uploadDays({ roomId: "r1", kind: "environment", uploadedAt: Date.parse("2026-11-28T15:00:00Z"), days: ["2026-11-24", "2026-11-26"] }, TZ);
  assert.deepEqual(days, ["2026-11-28", "2026-11-24", "2026-11-26"]);
  const uploads = [...days.map((day) => ({ kind: "environment" as const, day })), ...days.map((day) => ({ kind: "substrate" as const, day }))];
  const b = board({ uploads });
  assert.equal(line(b, "2026-11-24", "graphs").done, true);
  assert.equal(line(b, "2026-11-26", "dryback").done, true);
  assert.equal(line(b, "2026-11-25", "graphs").done, false, "a day the file has no reading for ticks nothing");
  // An old row with no days still counts on the day it was uploaded.
  assert.deepEqual(uploadDays({ roomId: "r1", kind: "substrate", uploadedAt: Date.parse("2026-11-25T15:00:00Z") }, TZ), ["2026-11-25"]);
});

test("board: a hand tick on a past day counts for that day", () => {
  const b = board({ tickIds: new Set([tickKey("r1", "pitchers", "2026-11-27")]) });
  assert.equal(line(b, "2026-11-27", "pitchers").how, "tick");
  assert.equal(line(b, "2026-11-26", "pitchers").done, false);
});

/* ------------------------------ the checklist's own rules ------------------------------ */

const day = "2026-11-27";
const states = (e: Partial<Checkin>) => Object.fromEntries(taskStates(DEFAULT_TASKS, { room, day, entries: [ci(day, e)], ticks: new Set(), uploads: [], openAssigned: 0, photosOn: true }).map((s) => [s.task.id, s]));

test("tasks: the runoff line asks for pH as well, and says so when it is the only thing missing", () => {
  const noPh = [1, 2].flatMap((zone) => [1, 2].map((n) => ({ zone, source: "plant" as const, n, ec: 4, ml: 250 })));
  const s = states({ zones: noPh });
  assert.equal(s.runoff.done, false);
  assert.equal(s.runoff.hint, "pH missing in 2 zones");
  assert.equal(states({ zones: noPh.map((z) => ({ ...z, ph: 6 })) }).runoff.done, true);
  // No runoff from a plant: 0 mL needs neither EC nor pH.
  assert.equal(states({ zones: noPh.map((z) => ({ ...z, ec: undefined, ml: 0 })) }).runoff.done, true);
});

test("tasks: a water content alone does not tick the dryback line", () => {
  assert.equal(states({ substrateWc: 55 }).dryback.done, false);
  assert.equal(states({ dryback: 12 }).dryback.done, true);
});
