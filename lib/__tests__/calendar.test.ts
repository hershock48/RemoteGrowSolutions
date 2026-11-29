import { test } from "node:test";
import assert from "node:assert/strict";
import { agendaDays, byDay, firstParam, flowerDayParts, flowerWeekParts, inCalendarYears, isLate, isRunItem, laterOnRoom, mergeEvent, runsInRoomOrder, weekFrom } from "../calendar";
import type { CalEvent, Cycle, Room } from "../types";

/**
 * The calendar's rules (lib/calendar.ts): the week an address asks for, what
 * a save writes over the stored item, and the week read day by day.
 */

const TODAY = "2026-11-28"; // a Saturday
const ctx = { id: "ev_new", facilityId: "fac_1", viewer: "client" as const, now: 1_800_000_000_000 };

const ev = (over: Partial<CalEvent>): CalEvent => ({
  id: "ev_1",
  facilityId: "fac_1",
  date: "2026-11-25",
  title: "Item",
  kind: "task",
  owner: "client",
  source: "manual",
  createdBy: "client",
  createdAt: 1_700_000_000_000,
  ...over,
});

test("calendar: a week from the address, or this week when the value is not one", () => {
  assert.equal(weekFrom("2026-11-25", TODAY), "2026-11-23");
  assert.equal(weekFrom(undefined, TODAY), "2026-11-23");
  assert.equal(weekFrom("garbage", TODAY), "2026-11-23");
  assert.equal(weekFrom("2026-02-30", TODAY), "2026-11-23");
  // Years nobody plans in: a tampered address drew "-000001-12" and "+010000-01".
  assert.equal(weekFrom("0000-01-01", TODAY), "2026-11-23");
  assert.equal(weekFrom("9999-12-27", TODAY), "2026-11-23");
  assert.equal(weekFrom("1999-12-31", TODAY), "2026-11-23");
  // The edges still page, and the week of 1 Jan 2000 starts in 1999.
  assert.equal(weekFrom("2000-01-01", TODAY), "1999-12-27");
  assert.equal(weekFrom("2099-12-31", TODAY), "2099-12-28");
  assert.equal(weekFrom(["2026-11-25"], TODAY), "2026-11-23");
  assert.equal(inCalendarYears("2100-01-01"), false);
  assert.equal(inCalendarYears("2026-11-28"), true);
});

test("calendar: one value per search key, the first when the address repeats it", () => {
  assert.equal(firstParam("ev_1"), "ev_1");
  assert.equal(firstParam(undefined), undefined);
  // A refused move of a run's item lands on "...&edit=ev_1&err=...&edit=ev_1" once the runs hook is in.
  assert.equal(firstParam(["ev_1", "ev_1"]), "ev_1");
  assert.equal(firstParam(["ev_1", "ev_2"]), "ev_1");
  assert.equal(firstParam([]), undefined);
  assert.equal(firstParam([7]), undefined);
  assert.equal(firstParam(7), undefined);
});

test("calendar: a change keeps the room, kind and owner the form did not send", () => {
  const stored = ev({ kind: "milestone", roomId: "room_2", owner: "rgs", note: "Bring the meter" });
  const e = mergeEvent(stored, { title: "Item", date: "2026-11-26" }, ctx);
  assert.equal(e.id, "ev_1");
  assert.equal(e.kind, "milestone");
  assert.equal(e.roomId, "room_2");
  assert.equal(e.owner, "rgs");
  assert.equal(e.note, "Bring the meter");
  assert.equal(e.date, "2026-11-26");
  assert.equal(e.createdBy, "client");
  assert.equal(e.createdAt, stored.createdAt);
  assert.equal(e.updatedAt, ctx.now);
});

test("calendar: what the form sent is saved, an empty room is the whole facility and an empty note clears it", () => {
  const stored = ev({ kind: "milestone", roomId: "room_2", owner: "rgs", note: "Bring the meter" });
  const e = mergeEvent(stored, { title: "Renamed", date: "2026-11-25", kind: "review", roomId: "", owner: "client", note: "" }, ctx);
  assert.equal(e.title, "Renamed");
  assert.equal(e.kind, "review");
  assert.equal(e.roomId, undefined);
  assert.equal(e.owner, "client");
  assert.equal(e.note, undefined);
  // A kind that is not one of ours keeps the stored kind instead of turning into a task.
  assert.equal(mergeEvent(stored, { title: "x", date: "2026-11-25", kind: "party" }, ctx).kind, "milestone");
});

test("calendar: a run's own flip and harvest keep their kind, room and run whatever is sent", () => {
  const harvest = ev({ kind: "harvest", source: "auto", cycleId: "cyc_1", roomId: "room_1", title: "Flower 01 planned harvest" });
  assert.equal(isRunItem(harvest), true);
  const e = mergeEvent(harvest, { title: "Flower 01 planned harvest", date: "2026-12-10", kind: "task", roomId: "", owner: "client" }, ctx);
  assert.equal(e.kind, "harvest");
  assert.equal(e.roomId, "room_1");
  assert.equal(e.cycleId, "cyc_1");
  assert.equal(e.source, "auto");
  assert.equal(e.date, "2026-12-10");
  // A dated task that belongs to a run is an ordinary item.
  assert.equal(isRunItem(ev({ kind: "task", source: "manual", cycleId: "cyc_1" })), false);
  // The seeded weekly call is "auto" with no run.
  assert.equal(isRunItem(ev({ kind: "call", source: "auto" })), false);
});

test("calendar: a new item takes the form's values and the defaults", () => {
  const e = mergeEvent(null, { title: "Defoliation", date: "2026-12-02", kind: "task", roomId: "room_3", owner: "rgs", note: "" }, ctx);
  assert.equal(e.id, "ev_new");
  assert.equal(e.facilityId, "fac_1");
  assert.equal(e.roomId, "room_3");
  assert.equal(e.owner, "rgs");
  assert.equal(e.source, "manual");
  assert.equal(e.createdBy, "client");
  assert.equal(e.createdAt, ctx.now);
  assert.equal(e.updatedAt, undefined);
  assert.equal(e.note, undefined);
  // The room page's form sends no note and no kind of its own choosing.
  const fromRoom = mergeEvent(null, { title: "Spray", date: "2026-12-02", kind: "task", roomId: "room_1", owner: "client" }, ctx);
  assert.equal(fromRoom.note, undefined);
  assert.equal(fromRoom.kind, "task");
});

test("calendar: a stored field no form knows about survives a change", () => {
  const stored = { ...ev({ doneAt: 5, doneBy: "rgs" as const }), extra: "kept" } as CalEvent;
  const e = mergeEvent(stored, { title: "Item", date: "2026-11-25" }, ctx) as CalEvent & { extra?: string };
  assert.equal(e.extra, "kept");
  assert.equal(e.doneAt, 5);
  assert.equal(e.doneBy, "rgs");
});

test("calendar: past due is open work before today, never a flip or a harvest", () => {
  assert.equal(isLate(ev({ date: "2026-11-27" }), TODAY), true);
  assert.equal(isLate(ev({ date: TODAY }), TODAY), false);
  assert.equal(isLate(ev({ date: "2026-11-27", doneAt: 1 }), TODAY), false);
  assert.equal(isLate(ev({ date: "2026-11-27", kind: "harvest" }), TODAY), false);
  assert.equal(isLate(ev({ date: "2026-11-27", kind: "flip" }), TODAY), false);
});

const room = (id: string, name: string, over: Partial<Room> = {}) => ({ id, name, ...over }) as Room;
const run = (id: string, roomId: string, flipDate: string, createdAt: number, status: Cycle["status"] = "active") => ({ id, roomId, flipDate, createdAt, status }) as Cycle;

test("calendar: runs are listed in the Rooms tab's order, not newest first", () => {
  const rooms = [room("r1", "Flower 01"), room("r2", "Flower 02"), room("r3", "Flower 03", { archivedAt: 1 }), room("r4", "Flower 04")];
  // The store lists runs newest first.
  const cycles = [run("c4", "r4", "2026-11-19", 40), run("c3", "r3", "2026-11-05", 30), run("c2", "r2", "2026-10-22", 20), run("c1", "r1", "2026-10-08", 10), run("c0", "r1", "2026-07-01", 5, "harvested")];
  const runs = runsInRoomOrder(rooms, cycles);
  assert.deepEqual(
    runs.map((r) => r.name),
    ["Flower 01", "Flower 02", "Flower 04"]
  );
  assert.deepEqual(flowerDayParts(runs, TODAY), ["Flower 01 day 52", "Flower 02 day 38", "Flower 04 day 10"]);
  // A run that flips later in the week is left out of the days before its flip.
  const later = runsInRoomOrder([room("r5", "Flower 05")], [run("c5", "r5", "2026-12-02", 1)]);
  assert.deepEqual(flowerDayParts(later, "2026-11-30"), []);
  assert.deepEqual(flowerWeekParts(later, "2026-11-30"), ["Flower 05 days 1 to 5"]);
  assert.deepEqual(flowerWeekParts(runs, "2026-11-30"), ["Flower 01 days 54 to 60", "Flower 02 days 40 to 46", "Flower 04 days 12 to 18"]);
  assert.deepEqual(flowerWeekParts(later, "2026-11-23"), []);
  // The flip day itself is day 1, alone.
  assert.deepEqual(flowerWeekParts(runsInRoomOrder([room("r6", "Veg 2")], [run("c6", "r6", "2026-11-29", 1)]), "2026-11-23"), ["Veg 2 day 1"]);
});

test("calendar: the week day by day keeps today, drops empty days and keeps earlier open work", () => {
  const week = "2026-11-23";
  const events = [ev({ id: "b", date: "2026-11-24", createdAt: 2 }), ev({ id: "a", date: "2026-11-24", createdAt: 1, doneAt: 3 }), ev({ id: "c", date: "2026-11-26" })];
  const days = agendaDays(week, events, TODAY);
  assert.deepEqual(
    days.map((d) => [d.day, d.isToday, d.items.map((e) => e.id)]),
    [
      ["2026-11-24", false, ["a", "b"]],
      ["2026-11-26", false, ["c"]],
      ["2026-11-28", true, []],
    ]
  );
  // Another week has no "today": only its days with items.
  assert.deepEqual(
    agendaDays("2026-11-30", [ev({ date: "2026-12-02" })], TODAY).map((d) => d.day),
    ["2026-12-02"]
  );
  assert.deepEqual(agendaDays("2026-11-30", [], TODAY), []);
});

test("calendar: a room lists three later items, and the one just added wherever it falls", () => {
  const later = ["a", "b", "c", "d", "e"].map((id, i) => ev({ id, date: `2027-01-0${i + 1}` }));
  const ids = (l: CalEvent[]) => l.map((e) => e.id);
  const plain = laterOnRoom(later);
  assert.deepEqual(ids(plain.shown), ["a", "b", "c"]);
  assert.deepEqual(ids(plain.rest), ["d", "e"]);
  // Added for a day past the first three: listed after them, and not counted as one more.
  const added = laterOnRoom(later, "e");
  assert.deepEqual(ids(added.shown), ["a", "b", "c", "e"]);
  assert.deepEqual(ids(added.rest), ["d"]);
  // Added among the first three, or not here at all: nothing changes.
  assert.deepEqual(ids(laterOnRoom(later, "b").shown), ["a", "b", "c"]);
  assert.deepEqual(ids(laterOnRoom(later, "ev_elsewhere").rest), ["d", "e"]);
  assert.deepEqual(laterOnRoom([], "e"), { shown: [], rest: [] });
});

test("calendar: items of one day keep the order they were made in", () => {
  const list = [ev({ id: "z", date: "2026-11-24", createdAt: 5 }), ev({ id: "y", date: "2026-11-23", createdAt: 9 }), ev({ id: "x", date: "2026-11-24", createdAt: 1 })];
  assert.deepEqual(
    list.sort(byDay).map((e) => e.id),
    ["y", "x", "z"]
  );
});
