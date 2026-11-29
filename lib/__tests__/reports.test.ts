import { test } from "node:test";
import assert from "node:assert/strict";
import { draftReport, draftWeekFor, itemsText, reportLines, runForWeek, sameWords, weekWords, type WeekInput } from "../report";
import type { CalEvent, CallNote, Checkin, Cycle, ReportText, Room } from "../types";

const room = (id: string, name: string, extra: Partial<Room> = {}): Room => ({
  id,
  facilityId: "f1",
  name,
  kind: "flower",
  fixtureModel: "",
  fixtureCount: 42,
  canopySqft: 640,
  substrate: "Rockwool",
  containerGal: 1.6,
  plantsPerLight: 12,
  emittersPerPlant: 2,
  emitterGph: 0.5,
  vegDays: 21,
  flowerDays: 63,
  hvac: "",
  dehu: "",
  controller: "",
  sensorPlatform: "",
  genetics: "",
  targets: { tempF: [76, 82], rh: [55, 65], runoffEcMax: 4.5, runoffPct: [10, 20] },
  createdAt: 0,
  ...extra,
});
const run = (id: string, roomId: string, flipDate: string, extra: Partial<Cycle> = {}): Cycle => ({ id, facilityId: "f1", roomId, genetic: "GMO", flipDate, status: "active", createdAt: 0, ...extra });
const entry = (roomId: string, cycleId: string | undefined, day: string, extra: Partial<Checkin> = {}): Checkin => ({
  id: `k${roomId}${day}`,
  facilityId: "f1",
  roomId,
  cycleId,
  at: Date.parse(`${day}T12:00:00Z`),
  day,
  observations: "",
  submittedBy: "client",
  ...extra,
});
const event = (id: string, date: string, title: string, extra: Partial<CalEvent> = {}): CalEvent => ({ id, facilityId: "f1", date, title, kind: "task", owner: "client", source: "manual", createdBy: "rgs", createdAt: 0, ...extra });
const WEEK = "2026-11-16"; // Monday to Sunday Nov 22
const draft = (over: Partial<WeekInput>) => draftReport({ weekOf: WEEK, rooms: [], cycles: [], checkins: [], events: [], upcoming: [], flags: [], ...over });
const all = (d: { behind: string[]; ahead: string[]; actions: { text: string }[] }) => [...d.behind, ...d.ahead, ...d.actions.map((a) => a.text)].join("\n");

/**
 * The report's edit boxes and the words around a report (2026-11-28).
 */

test("reports: an item with its own line breaks survives the box unchanged", () => {
  const items = ['Flower 03, GMO, day 12 to 18. Grower noted: "Fade starting.\nChecking feed EC tomorrow."', "Completed: Defoliation, day 21.", "- a list\n- of three\n- lines"];
  const box = itemsText(items);
  assert.equal(box.split("\n").length, 6);
  assert.deepEqual(reportLines(box), ['Flower 03, GMO, day 12 to 18. Grower noted: "Fade starting.\nChecking feed EC tomorrow."', "Completed: Defoliation, day 21.", "a list\n- of three\n- lines"]);
  // Saved twice, nothing changes the second time.
  assert.deepEqual(reportLines(itemsText(reportLines(box))), reportLines(box));
});

test("reports: one item a line, as before, for text typed or pasted", () => {
  assert.deepEqual(reportLines("one\ntwo\r\n\n- three\n• four"), ["one", "two", "three", "four"]);
  // The same indent on every line is a list, not one long item.
  assert.deepEqual(reportLines("  one\n  two\n  three"), ["one", "two", "three"]);
  // A blank line ends an item even before an indented line.
  assert.deepEqual(reportLines("one\n\n   two"), ["one", "two"]);
  // One stray space at the start of a typed line keeps it an item of its own.
  assert.deepEqual(reportLines("Flower 01 week was steady.\n Flower 02 drifted."), ["Flower 01 week was steady.", "Flower 02 drifted."]);
  assert.deepEqual(reportLines(" one\n two\n  three"), ["one", "two", "three"]);
  // Two spaces further in, as the box draws a break, or a tab, continue the item.
  assert.deepEqual(reportLines("one\n  more of one\ntwo\n\tmore of two"), ["one\nmore of one", "two\nmore of two"]);
});

test("reports: the same words are the same report", () => {
  const a: ReportText = { behind: ["x"], ahead: [], exceptions: [], note: "Hi ", actions: [{ text: "t", owner: "client", due: "2026-12-03" }] };
  assert.ok(sameWords(a, { ...a, note: "Hi" }));
  assert.ok(!sameWords(a, { ...a, behind: ["y"] }));
  assert.ok(!sameWords(a, { ...a, actions: [{ text: "t", owner: "rgs", due: "2026-12-03" }] }));
});

test("reports: a week in words, and the week Draft report offers", () => {
  assert.equal(weekWords("2026-11-16"), "Nov 16 to 22");
  assert.equal(weekWords("2026-11-30"), "Nov 30 to Dec 6");
  assert.equal(weekWords("2025-11-17", "2026-01-05"), "Nov 17 to 23, 2025");
  assert.equal(weekWords("2026-12-28", "2026-12-30"), "Dec 28 to Jan 3, 2027");
  // Monday to Thursday: last week. Friday to Sunday: the week that is ending.
  assert.equal(draftWeekFor("2026-11-23"), "2026-11-16");
  assert.equal(draftWeekFor("2026-11-26"), "2026-11-16");
  assert.equal(draftWeekFor("2026-11-27"), "2026-11-23");
  assert.equal(draftWeekFor("2026-11-28"), "2026-11-23");
  assert.equal(draftWeekFor("2026-11-29"), "2026-11-23");
});

test("draft: a room whose run flipped after the week is left out, with no action and no day 0", () => {
  const r1 = room("r1", "Flower 01");
  const d = draft({ rooms: [r1], cycles: [run("c1", "r1", "2026-11-23")] });
  assert.equal(d.behind.length, 0);
  assert.equal(d.actions.length, 0);
  assert.doesNotMatch(all(d), /day 0|check-in/);
});

test("draft: a running room with nothing entered is asked for an entry every weekday", () => {
  const d = draft({ rooms: [room("r1", "Flower 01")], cycles: [run("c1", "r1", "2026-10-08")] });
  assert.equal(d.behind[0], "Flower 01, GMO, day 40 to 46. No entries this week.");
  assert.deepEqual(d.actions, [{ text: "Flower 01: enter data every weekday.", owner: "client" }]);
  assert.doesNotMatch(all(d), /three weekly|check-in/);
});

test("draft: a flip inside the week starts at day 1 and says the day", () => {
  const d = draft({ rooms: [room("r1", "Flower 04")], cycles: [run("c1", "r1", "2026-11-19")], checkins: [entry("r1", "c1", "2026-11-19"), entry("r1", "c1", "2026-11-20")] });
  assert.match(d.behind[0], /^Flower 04, GMO, flipped Thu Nov 19, day 1 to 4\. 2 entries\./);
});

test("draft: a room that turned over mid-week names both runs, once", () => {
  const old = run("c0", "r1", "2026-09-17", { genetic: "Gelato 41", status: "harvested", harvestedOn: "2026-11-18", outcome: { dryGrams: 29800 } });
  const now = run("c1", "r1", "2026-11-19");
  const d = draft({ rooms: [room("r1", "Flower 01")], cycles: [now, old], checkins: [entry("r1", "c0", "2026-11-16"), entry("r1", "c1", "2026-11-20")] });
  assert.match(d.behind[0], /^Flower 01, Gelato 41, day 61 to 63, harvested Wed Nov 18, 29,800 g dry; GMO, flipped Thu Nov 19, day 1 to 4\. 2 entries\./);
  assert.equal(d.behind[0].split("Flower 01").length, 2);
  // The chart takes the run with more of the week, the newer on a tie.
  assert.equal(runForWeek("r1", [old, now], [entry("r1", "c0", "2026-11-16"), entry("r1", "c1", "2026-11-20")], WEEK, "2026-11-22")?.id, "c1");
  assert.equal(runForWeek("r1", [old, now], [entry("r1", "c0", "2026-11-16"), entry("r1", "c0", "2026-11-17")], WEEK, "2026-11-22")?.id, "c0");
});

test("draft: flips and harvests are dates, never work done or owed, and a title naming its room is not tagged", () => {
  const r1 = room("r1", "Flower 01");
  const r3 = room("r3", "1");
  const events = [
    event("e1", "2026-11-19", "Flower 01 flipped", { kind: "flip", source: "auto", roomId: "r1", doneAt: 1 }),
    event("e2", "2026-11-21", "Flower 01 planned harvest", { kind: "harvest", source: "auto", roomId: "r1" }),
    event("e3", "2026-11-18", "Review Flower 01 substrate EC", { kind: "review", owner: "rgs", roomId: "r1" }),
    event("e4", "2026-11-17", "Defoliation, day 21", { roomId: "r3", doneAt: 1 }),
  ];
  const upcoming = [event("e5", "2026-11-25", "Flower 01 planned harvest", { kind: "harvest", source: "auto", roomId: "r1" }), event("e6", "2026-11-26", "Weekly consultation", { kind: "call", owner: "rgs", source: "auto" })];
  const d = draft({ rooms: [r1, r3], cycles: [run("c1", "r1", "2026-09-23")], checkins: [entry("r1", "c1", "2026-11-17")], events, upcoming });
  const text = all(d);
  assert.doesNotMatch(text, /flipped \(|planned harvest \(|Flower 01 \(Flower 01\)|\(Flower 01\)/);
  assert.match(text, /Completed: Defoliation, day 21 \(1\)\./);
  assert.match(text, /Still open from the week: Review Flower 01 substrate EC, due Wed Nov 18\./);
  assert.deepEqual(d.actions.map((a) => a.text), ["Review Flower 01 substrate EC"]);
  assert.deepEqual(d.ahead.slice(0, 1), ["Thu Nov 26: Weekly consultation (consultant)."]);
});

test("draft: a planned harvest reads as a date, never 'N days after this week closes'", () => {
  const r1 = room("r1", "Flower 01");
  const soon = draft({ rooms: [r1], cycles: [run("c1", "r1", "2026-09-22", { plannedHarvest: "2026-11-23" })] });
  assert.ok(soon.ahead.includes("Flower 01's planned harvest is Mon Nov 23."));
  const inside = draft({ rooms: [r1], cycles: [run("c1", "r1", "2026-09-20", { plannedHarvest: "2026-11-22" })], checkins: [entry("r1", "c1", "2026-11-17")] });
  assert.match(inside.behind[0], /day 58 to 64\. Planned harvest Sun Nov 22\. 1 entry\./);
  assert.doesNotMatch(all(inside) + all(soon), /days after|1 days|0 days/);
});

test("draft: EC keeps its decimal and every average is judged against its target", () => {
  const r1 = room("r1", "Flower 01");
  const d = draft({ rooms: [r1], cycles: [run("c1", "r1", "2026-10-08")], checkins: [entry("r1", "c1", "2026-11-17", { runoffEc: 4, feedEc: 3, tempF: 84, rh: 67, runoffPct: 8 })] });
  assert.match(d.behind[0], /Runoff averaged 8%, under the 10 to 20% target\. Runoff EC averaged 4\.0 against a 3\.0 feed, under the 4\.5 ceiling\. Temperature averaged 84°F, over the 76 to 82°F target\. RH averaged 67%, over the 55 to 65% target\./);
});

test("draft: a note typed on two lines is one item with its line break, and survives a save", () => {
  const r1 = room("r1", "Flower 03");
  const d = draft({ rooms: [r1], cycles: [run("c1", "r1", "2026-11-01")], checkins: [entry("r1", "c1", "2026-11-17", { observations: "Fade starting.\r\nChecking feed EC tomorrow.\n" }), entry("r1", "c1", "2026-11-18", { observations: "Fade starting.\r\nChecking feed EC tomorrow." })] });
  assert.equal(d.behind.length, 1);
  assert.match(d.behind[0], /Grower noted: "Fade starting\.\nChecking feed EC tomorrow\."$/);
  // The edit box and back: the same items, so one Save changes nothing.
  assert.deepEqual(reportLines(itemsText(d.behind)), d.behind);
  assert.deepEqual(reportLines(itemsText(d.ahead)), d.ahead);
});

test("draft: the week's call items join the priority actions, unless done or already carried", () => {
  const r2 = room("r2", "Flower 02");
  const call: CallNote = {
    id: "call1",
    facilityId: "f1",
    heldOn: "2026-11-19",
    weekOf: WEEK,
    internal: "",
    client: "",
    createdAt: 0,
    actions: [
      { text: "Verify emitter delivery rates with a cup test", owner: "client", due: "2026-11-24", eventId: "ev1" },
      { text: "Restore eight shots a day on Flower 02", owner: "client" },
      { text: "Review Flower 02 substrate EC trend", owner: "rgs", due: "2026-11-30" },
      { text: "Clean the pitchers", owner: "client", due: "2026-11-20", eventId: "ev2" },
      { text: "Check the dosers", owner: "client", due: "2026-11-21", eventId: "ev3" },
    ],
  };
  const events = [event("ev2", "2026-11-20", "Clean the pitchers", { source: "call", doneAt: 1 }), event("ev3", "2026-11-21", "Check the dosers", { source: "call" })];
  // The grower moved the cup test from Nov 24 to Nov 25 on the calendar.
  const upcoming = [event("ev1", "2026-11-25", "Verify emitter delivery rates with a cup test", { source: "call", roomId: "r2" })];
  const d = draft({ rooms: [r2], events, upcoming, calls: [call] });
  assert.deepEqual(d.ahead, ["Wed Nov 25: Verify emitter delivery rates with a cup test (Flower 02, grower)."]);
  assert.deepEqual(
    d.actions.map((a) => [a.text, a.owner, a.due ?? ""]),
    [
      ["Check the dosers", "client", "2026-11-21"],
      ["Verify emitter delivery rates with a cup test", "client", "2026-11-25"],
      ["Restore eight shots a day on Flower 02", "client", ""],
      ["Review Flower 02 substrate EC trend", "rgs", "2026-11-30"],
    ]
  );
});
