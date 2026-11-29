import { test } from "node:test";
import assert from "node:assert/strict";
import { actionLine, findDue, pairItems, parseActions, parseLine, planCallSync } from "../calls";
import { namesRoom, roomNamedIn } from "../roomtag";
import type { ActionItem, CalEvent } from "../types";

/**
 * Call action items (2026-11-28): who owns a line, its date in the forms a
 * person types, its room, and how the calendar follows the note.
 */

const HELD = "2026-11-26"; // a Thursday
const rooms = [
  { id: "r1", name: "Flower 01" },
  { id: "r2", name: "Flower 02" },
  { id: "r3", name: "1" },
  { id: "r4", name: "Flower" },
];

test("calls: the owner word, consultant or the older rgs, any case", () => {
  assert.equal(parseLine("consultant: review EC by 2026-12-02", HELD)!.owner, "rgs");
  assert.equal(parseLine("Consultant: review EC", HELD)!.owner, "rgs");
  assert.equal(parseLine("CONSULTANT : review EC", HELD)!.text, "review EC");
  assert.equal(parseLine("rgs: review substrate trends", HELD)!.owner, "rgs");
  assert.equal(parseLine("grower: flush", HELD)!.owner, "client");
  assert.equal(parseLine("client: flush", HELD)!.owner, "client");
  assert.equal(parseLine("flush the slabs", HELD)!.owner, "client");
  assert.equal(parseLine("consultant: review EC", HELD)!.text, "review EC");
  assert.equal(parseLine("   ", HELD), null);
});

test("calls: dates in the forms a person types, year nearest the call", () => {
  const due = (s: string, ref = HELD) => findDue(s, ref).due;
  assert.equal(due("flush by 2026-12-03"), "2026-12-03");
  assert.equal(due("flush by Dec 3"), "2026-12-03");
  assert.equal(due("flush by December 3rd"), "2026-12-03");
  assert.equal(due("flush by Dec. 3"), "2026-12-03");
  assert.equal(due("flush Dec 3"), "2026-12-03");
  assert.equal(due("flush by 3 Dec"), "2026-12-03");
  assert.equal(due("flush by 12/3"), "2026-12-03");
  assert.equal(due("flush due 12/3"), "2026-12-03");
  assert.equal(due("flush by Thu 12/3"), "2026-12-03");
  assert.equal(due("flush by 12/3/26"), "2026-12-03");
  assert.equal(due("flush by 12/3/2026"), "2026-12-03");
  assert.equal(due("flush by Thu Dec 3"), "2026-12-03");
  assert.equal(due("flush by Friday"), "2026-11-27");
  assert.equal(due("flush by Thursday"), "2026-12-03"); // the call was a Thursday: the next one
  assert.equal(due("flush next Mon"), "2026-11-30");
  // A January date on a late-December call is the coming January.
  assert.equal(due("order media by Jan 4", "2026-12-28"), "2027-01-04");
  assert.equal(due("recap by Dec 30", "2027-01-03"), "2026-12-30");
  // Not dates: a light schedule, a fraction, a number pair with no "by".
  assert.equal(due("switch the lights to 12/12"), undefined);
  assert.equal(due("flip on 12/12"), undefined);
  assert.equal(due("cut the shot count by 1/2"), undefined);
  assert.equal(due("drop the feed by 3/4"), undefined);
  assert.equal(due("flush 12/3"), undefined);
  assert.equal(due("cut 1/2 of the fan leaves"), undefined);
  assert.equal(due("cut 1/2 of the fan leaves today"), undefined);
  assert.equal(due("flush on monitoring day"), undefined);
  assert.equal(due("work until sunset"), undefined);
  assert.equal(due("may need a flush"), undefined);
  assert.equal(due("decide 3 options"), undefined);
  assert.equal(due("flush by Feb 30"), undefined);
});

test("calls: may and march are words too, unless the line says they are dates", () => {
  const due = (s: string) => findDue(s, HELD).due;
  assert.equal(due("may 3 plants need culling"), undefined);
  assert.equal(due("you may 2 or 3 shots less"), undefined);
  assert.equal(due("march 2 trays to veg"), undefined);
  assert.equal(due("row 3 may need culling"), undefined);
  // With "by" or the like, a weekday, a year, or at the end of the line, they are dates.
  assert.equal(due("order media by May 3"), "2027-05-03");
  assert.equal(due("order media May 3"), "2027-05-03");
  assert.equal(due("order media 3 May."), "2027-05-03");
  assert.equal(due("Mon May 3 order media"), "2027-05-03");
  assert.equal(due("May 3 2027 order media"), "2027-05-03");
  assert.equal(due("on March 2 move the trays"), "2027-03-02");
  // Other months are dates anywhere in the line, as before.
  assert.equal(due("Dec 2 to Dec 4 dryback steering"), "2026-12-04");
  // Written back into the box, a closing May date reads the same again.
  const a = parseLine("grower: order media May 3", HELD)!;
  assert.equal(actionLine(a, HELD), "grower: order media by May 3");
  assert.deepEqual(parseLine(actionLine(a, HELD), HELD), a);
});

test("calls: a bare 12/3 after on or a weekday, and a leading zero, are dates; light hours are not", () => {
  const due = (s: string) => findDue(s, HELD).due;
  assert.equal(due("flush on 12/3"), "2026-12-03");
  assert.equal(due("wed 12/2 cup test"), "2026-12-02");
  assert.equal(due("order media by 01/06"), "2027-01-06");
  assert.equal(due("order media by 1/06"), "2027-01-06");
  // A small fraction with no zero or weekday stays a fraction.
  assert.equal(due("order media by 1/6"), undefined);
  // After "on", hours of light that add up to 24, unless a zero says it is a date.
  assert.equal(due("flip on 11/13"), undefined);
  assert.equal(due("flip on 12/12"), undefined);
  assert.equal(due("order media on 01/23"), "2027-01-23");
  assert.equal(due("go to 12/12 on Wed 12/2"), "2026-12-02");
  // The box writes a mid-line date back where it was typed.
  const a = parseLine("grower: wed 12/2 cup test", HELD)!;
  assert.equal(actionLine(a, HELD), "grower: wed 12/2 cup test");
  assert.equal(actionLine(parseLine("grower: flush on 12/3", HELD)!, HELD), "grower: flush by Dec 3");
});

test("calls: a date at the end leaves the text, one in the middle stays", () => {
  assert.deepEqual(findDue("flush Flower 02 by Dec 3", HELD), { due: "2026-12-03", text: "flush Flower 02" });
  assert.deepEqual(findDue("flush Flower 02, by 12/3.", HELD), { due: "2026-12-03", text: "flush Flower 02" });
  assert.deepEqual(findDue("verify emitter rates by 2026-11-08", HELD), { due: "2026-11-08", text: "verify emitter rates" });
  assert.deepEqual(findDue("by Dec 3 flush, then re-read", HELD), { due: "2026-12-03", text: "by Dec 3 flush, then re-read" });
  assert.deepEqual(findDue("no date here", HELD), { text: "no date here" });
});

test("calls: a line names one room by whole words, the longer name winning", () => {
  assert.equal(parseLine("grower: flush Flower 02 by Dec 3", HELD, rooms)!.roomId, "r2");
  assert.equal(parseLine("grower: flush flower 01", HELD, rooms)!.roomId, "r1");
  assert.equal(parseLine("grower: Defoliation, day 21", HELD, rooms)!.roomId, undefined);
  assert.equal(parseLine("grower: move Flower 01 plants to Flower 02", HELD, rooms)!.roomId, undefined);
  assert.equal(parseLine("grower: check the Flower room fans", HELD, rooms)!.roomId, "r4");
  assert.ok(namesRoom("Flower 01 flipped", "Flower 01"));
  assert.ok(!namesRoom("Defoliation, day 21", "1"));
  assert.ok(namesRoom("Room 1 flush", "1"));
  assert.equal(roomNamedIn("Room (1) flush", rooms)?.id, "r3");
});

test("calls: a name as short as A or 1 counts only after a room word, in its own case", () => {
  const short = [
    { id: "a", name: "A" },
    { id: "one", name: "1" },
    { id: "twelve", name: "12" },
    { id: "fl", name: "Flower" },
  ];
  assert.equal(roomNamedIn("Add a second fan", short), undefined);
  assert.equal(roomNamedIn("A second fan for the dry room", short), undefined);
  assert.equal(roomNamedIn("cut 1 plant", short), undefined);
  assert.equal(roomNamedIn("raise to 12 shots a day", short), undefined);
  assert.equal(roomNamedIn("check room A fans", short)?.id, "a");
  assert.equal(roomNamedIn("check the room a bit more", short), undefined);
  assert.equal(roomNamedIn("flush room #12", short)?.id, "twelve");
  // "Flower 1" is room 1, though "Flower" is a room's name as well.
  assert.equal(roomNamedIn("flush Flower 1 by Friday", short)?.id, "one");
  assert.equal(roomNamedIn("check the Flower fans", short)?.id, "fl");
  assert.equal(parseLine("grower: Add a second fan", HELD, short)!.roomId, undefined);
  // The items a run writes for itself name their room, so the calendar does not tag them twice.
  assert.ok(namesRoom("1 flipped", "1"));
  assert.ok(namesRoom("A planned harvest", "A"));
  assert.ok(!namesRoom("A second fan", "A"));
  assert.ok(!namesRoom("Defoliation, day 12", "12"));
});

test("calls: an item written back into the box reads the same when saved again", () => {
  const items: ActionItem[] = [
    { text: "Verify emitter delivery rates with a cup test", owner: "client", due: "2026-11-24" },
    { text: "Restore eight shots a day on Flower 02", owner: "client" },
    { text: "Review Flower 02 substrate EC trend", owner: "rgs", due: "2026-11-30" },
    { text: "by Dec 3 flush, then re-read", owner: "client", due: "2026-12-03" },
    { text: "Order media", owner: "client", due: "2027-06-01" },
  ];
  const box = items.map((a) => actionLine(a, "2026-11-19")).join("\n");
  assert.match(box, /^grower: Verify emitter delivery rates with a cup test by Nov 24$/m);
  assert.match(box, /^consultant: Review Flower 02 substrate EC trend by Nov 30$/m);
  assert.match(box, /^grower: by Dec 3 flush, then re-read$/m);
  assert.match(box, /^grower: Order media by Jun 1, 2027$/m);
  assert.deepEqual(parseActions(box, "2026-11-19"), items);
});

const ev = (id: string, extra: Partial<CalEvent>): CalEvent => ({
  id,
  facilityId: "f1",
  date: "2026-12-03",
  title: "x",
  kind: "task",
  owner: "client",
  source: "call",
  createdBy: "rgs",
  createdAt: 0,
  ...extra,
});
let n = 0;
const plan = (before: ActionItem[], after: ActionItem[], events: CalEvent[], delivered = true) =>
  planCallSync({ call: { id: "c1", facilityId: "f1", heldOn: HELD }, before, after, events, delivered, now: 5, newId: () => `ev${++n}` });

test("calls: nothing reaches the calendar before delivery", () => {
  const p = plan([], parseActions("grower: flush by Dec 3\nconsultant: review by Dec 4", HELD), [], false);
  assert.equal(p.create.length + p.update.length + p.remove.length, 0);
  assert.equal(p.actions.length, 2);
});

test("calls: delivery puts every dated line on the calendar, with its room and owner", () => {
  const p = plan([], parseActions("grower: flush Flower 02 by Dec 3\nconsultant: review EC by 12/4\ngrower: restore eight shots", HELD, rooms), []);
  assert.equal(p.create.length, 2);
  assert.deepEqual(
    p.create.map((e) => [e.title, e.date, e.owner, e.roomId, e.callId, e.source]),
    [
      ["flush Flower 02", "2026-12-03", "client", "r2", "c1", "call"],
      ["review EC", "2026-12-04", "rgs", undefined, "c1", "call"],
    ]
  );
  assert.equal(p.actions[0].eventId, p.create[0].id);
  assert.equal(p.actions[2].eventId, undefined);
});

test("calls: later saves follow the note, and keep what the calendar did", () => {
  const before: ActionItem[] = [
    { text: "flush Flower 02", owner: "client", due: "2026-12-03", roomId: "r2", eventId: "e1" },
    { text: "review EC", owner: "rgs", due: "2026-12-04", eventId: "e2" },
    { text: "check fans", owner: "client", due: "2026-12-05", eventId: "e3" },
    { text: "old ticked line", owner: "client", due: "2026-12-01", eventId: "e4" },
  ];
  const events = [
    // The grower moved the flush to Dec 7 on the calendar.
    ev("e1", { title: "flush Flower 02", date: "2026-12-07", roomId: "r2", callId: "c1" }),
    ev("e2", { title: "review EC", date: "2026-12-04", owner: "rgs", callId: "c1" }),
    ev("e3", { title: "check fans", date: "2026-12-05", callId: "c1" }),
    ev("e4", { title: "old ticked line", date: "2026-12-01", callId: "c1", doneAt: 1 }),
  ];
  const after = parseActions(
    [
      "grower: flush Flower 02 by Dec 3", // unchanged: the grower's Dec 7 stands
      "consultant: review EC and substrate by Dec 9", // reworded and re-dated
      "grower: a new line by Dec 10",
    ].join("\n"),
    HELD,
    rooms
  );
  const p = plan(before, after, events);
  assert.deepEqual(p.update.map((e) => [e.id, e.date, e.title]), [["e2", "2026-12-09", "review EC and substrate"]]);
  assert.deepEqual(p.create.map((e) => [e.title, e.date]), [["a new line", "2026-12-10"]]);
  // check fans is gone and open: removed. The ticked line stays.
  assert.deepEqual(p.remove, ["e3"]);
  assert.deepEqual(p.actions.map((a) => a.eventId), ["e1", "e2", p.create[0].id]);
});

test("calls: a date taken off a line takes its open item off; one removed on the calendar stays removed", () => {
  const before: ActionItem[] = [
    { text: "flush", owner: "client", due: "2026-12-03", eventId: "e1" },
    { text: "review", owner: "rgs", due: "2026-12-04", eventId: "gone" },
  ];
  const p = plan(before, parseActions("grower: flush\nconsultant: review by Dec 4", HELD), [ev("e1", { title: "flush", callId: "c1" })]);
  assert.deepEqual(p.remove, ["e1"]);
  assert.equal(p.create.length, 0);
  // Re-dated in the note: it comes back.
  const q = plan(before, parseActions("grower: flush\nconsultant: review by Dec 8", HELD), [ev("e1", { title: "flush", callId: "c1" })]);
  assert.deepEqual(q.create.map((e) => e.date), ["2026-12-08"]);
});

test("calls: an item written by the old code is taken over, not doubled", () => {
  const before: ActionItem[] = [{ text: "Verify emitter delivery rates with a cup test", owner: "client", due: "2026-11-24" }];
  const legacy = ev("old1", { title: "Verify emitter delivery rates with a cup test", date: "2026-11-24", roomId: "r2" });
  const other = ev("old2", { title: "Verify emitter delivery rates with a cup test", date: "2026-10-01", note: "From the call of 2026-09-24." });
  const after = parseActions("grower: Verify emitter delivery rates with a cup test by Nov 24\ngrower: added later by Dec 2", "2026-11-19");
  const p = planCallSync({ call: { id: "c9", facilityId: "f1", heldOn: "2026-11-19" }, before, after, events: [other, legacy], delivered: true, now: 5, newId: () => "new" });
  assert.equal(p.actions[0].eventId, "old1");
  assert.deepEqual(p.update.map((e) => [e.id, e.callId]), [["old1", "c9"]]);
  assert.deepEqual(p.create.map((e) => e.title), ["added later"]);
});

test("calls: a line replaced after its item was ticked gets an item of its own, and the ticked one stays", () => {
  const before: ActionItem[] = [{ text: "check the emitters on the pump", owner: "client", due: "2026-12-03", eventId: "e1" }];
  const ticked = ev("e1", { title: "check the emitters on the pump", callId: "c1", doneAt: 1, doneBy: "client" });
  const p = plan(before, parseActions("grower: check the runoff on the pump by Dec 3", HELD), [ticked]);
  assert.equal(p.update.length, 0);
  assert.deepEqual(p.remove, []);
  assert.deepEqual(p.create.map((e) => [e.title, e.date, e.doneAt]), [["check the runoff on the pump", "2026-12-03", undefined]]);
  assert.equal(p.actions[0].eventId, p.create[0].id);
  // The next step after a ticked flush: moved, retitled and ticked before; a new open item now.
  const flush: ActionItem[] = [{ text: "flush Flower 02 to 2.8 EC", owner: "client", due: "2026-12-01", roomId: "r2", eventId: "e3" }];
  const q = plan(flush, parseActions("grower: flush Flower 02 to 2.5 EC by Dec 4", HELD, rooms), [ev("e3", { title: "flush Flower 02 to 2.8 EC", date: "2026-12-01", roomId: "r2", callId: "c1", doneAt: 1 })]);
  assert.equal(q.update.length, 0);
  assert.deepEqual(q.remove, []);
  assert.deepEqual(q.create.map((e) => [e.title, e.date, e.roomId]), [["flush Flower 02 to 2.5 EC", "2026-12-04", "r2"]]);
});

test("calls: a line replaced after its item was removed on the calendar still reaches the calendar", () => {
  const before: ActionItem[] = [{ text: "check the emitters on the pump", owner: "client", due: "2026-12-03", eventId: "e1" }];
  const p = plan(before, parseActions("grower: check the runoff on the pump by Dec 3", HELD), []);
  assert.deepEqual(p.create.map((e) => [e.title, e.date]), [["check the runoff on the pump", "2026-12-03"]]);
  assert.equal(p.actions[0].eventId, p.create[0].id);
  // The same words with the same date: it stays removed, as before.
  const q = plan(before, parseActions("grower: check the emitters on the pump by Dec 3", HELD), []);
  assert.equal(q.create.length, 0);
});

test("calls: a reworded line still takes over an open item, keeping the grower's date, and prefers it to a ticked one", () => {
  const before: ActionItem[] = [{ text: "check the emitters on the pump", owner: "client", due: "2026-12-03", eventId: "e1" }];
  const moved = ev("e1", { title: "check the emitters on the pump", date: "2026-12-05", callId: "c1" });
  const p = plan(before, parseActions("grower: check the emitters on the pump and its filter by Dec 3", HELD), [moved]);
  assert.deepEqual(p.update.map((e) => [e.id, e.title, e.date]), [["e1", "check the emitters on the pump and its filter", "2026-12-05"]]);
  assert.equal(p.create.length + p.remove.length, 0);
  // Two earlier lines alike, one ticked and one open: the open one follows the new words.
  const two: ActionItem[] = [
    { text: "flush Flower 02 to 2.8 EC", owner: "client", due: "2026-12-01", eventId: "t1" },
    { text: "flush Flower 02 to 2.6 EC", owner: "client", due: "2026-12-02", eventId: "o1" },
  ];
  const q = plan(two, parseActions("grower: flush Flower 02 to 2.5 EC by Dec 4", HELD), [
    ev("t1", { title: "flush Flower 02 to 2.8 EC", date: "2026-12-01", callId: "c1", doneAt: 1 }),
    ev("o1", { title: "flush Flower 02 to 2.6 EC", date: "2026-12-02", callId: "c1" }),
  ]);
  assert.deepEqual(q.update.map((e) => [e.id, e.title, e.date]), [["o1", "flush Flower 02 to 2.5 EC", "2026-12-04"]]);
  assert.deepEqual(q.remove, []);
  assert.equal(q.create.length, 0);
});

test("calls: little words shared do not make two lines one task", () => {
  assert.deepEqual(pairItems([{ text: "check the fans", owner: "client" }], [{ text: "check the pumps", owner: "client" }]), [undefined]);
  assert.deepEqual(pairItems([{ text: "review EC", owner: "rgs" }], [{ text: "review EC and substrate", owner: "rgs" }]), [0]);
});

test("calls: pairing follows a reworded line of the same owner", () => {
  const before: ActionItem[] = [
    { text: "verify emitter rates on six plants", owner: "client" },
    { text: "review substrate EC", owner: "rgs" },
  ];
  const after: ActionItem[] = [
    { text: "review substrate EC trend", owner: "rgs" },
    { text: "verify emitter rates on eight plants", owner: "client" },
    { text: "something else entirely", owner: "client" },
  ];
  assert.deepEqual(pairItems(before, after), [1, 0, undefined]);
});
