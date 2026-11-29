import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA } from "../schema";
import { addDays } from "../dates";
import type { CalEvent, CallNote, Checkin, Report, Room } from "../types";

/**
 * The store's reads that keep to what a page shows (2026-11-28): each room's
 * own latest entries, only the open past items, one room's scheduled items,
 * the newest reports and call notes with a count beside them, and a run read
 * only as far as a report's week. These run the real lib/store.ts on the
 * in-memory PGlite a deployment with no database opens.
 */

// lib/store.ts starts with `import "server-only"`, which only the Next bundler
// resolves: map it to an empty module. With no database address and no data
// folder in production mode, the store opens in memory (and seeds the demo,
// which these tests leave alone).
register("data:text/javascript,export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }");
for (const k of Object.keys(process.env)) if (/DATABASE_URL|POSTGRES_URL|^RGS_DATA_DIR$/.test(k)) delete process.env[k];
(process.env as Record<string, string>).NODE_ENV = "production";
type Store = (typeof import("../store"))["store"];
let loaded: Promise<Store> | undefined;
const open = () => (loaded ??= import("../store").then((m) => m.store));

// Each test writes its own facility, so none sees another's rows.
let n = 0;
const facility = () => `fac_data_t${++n}`;
const room = (facilityId: string, name: string, createdAt = 1): Room => ({ id: `${facilityId}_${name}`, facilityId, name, kind: "flower", createdAt }) as unknown as Room;
const entry = (r: Room, day: string, at: number, extra: Partial<Checkin> = {}): Checkin => ({ id: `chk_${r.id}_${day}_${at}`, facilityId: r.facilityId, roomId: r.id, day, at, observations: "", submittedBy: "client", ...extra });
const item = (facilityId: string, id: string, date: string, extra: Partial<CalEvent> = {}): CalEvent => ({ id: `${facilityId}_${id}`, facilityId, date, title: id, kind: "task", owner: "client", source: "manual", createdBy: "rgs", createdAt: 1, ...extra });
const ms = (day: string, hour = 12) => Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);

test("recentCheckins: each room's own latest eight, newest first, however quiet the room", async () => {
  const store = await open();
  const f = facility();
  const busy = room(f, "busy"), steady = room(f, "steady"), quiet = room(f, "quiet");
  for (const r of [busy, steady, quiet]) await store.saveRoom(r);
  // 810 days of entries in one room: more than the 800 the facility-wide read kept.
  for (let i = 0; i < 810; i++) await store.saveCheckin(entry(busy, addDays("2026-11-27", -i), ms(addDays("2026-11-27", -i))));
  for (let i = 0; i < 5; i++) await store.saveCheckin(entry(steady, addDays("2026-11-27", -i), ms(addDays("2026-11-27", -i))));
  // Two saves on one day: the later one first. A Monday entered on Friday stays behind Thursday.
  await store.saveCheckin(entry(steady, "2026-11-27", ms("2026-11-27", 18), { id: "steady-late" }));
  await store.saveCheckin(entry(steady, "2026-11-16", ms("2026-11-27", 20), { id: "steady-backfill" }));
  // The quiet room's last entries are two years old, behind every one of the busy room's.
  for (let i = 0; i < 3; i++) await store.saveCheckin(entry(quiet, addDays("2024-07-10", -i), ms(addDays("2024-07-10", -i))));

  const recent = await store.recentCheckins(f);
  assert.equal(recent.get(busy.id)?.length, 8);
  assert.deepEqual(recent.get(busy.id)?.map((c) => c.day), Array.from({ length: 8 }, (_, i) => addDays("2026-11-27", -i)));
  const s = recent.get(steady.id)!.map((c) => c.id);
  assert.equal(s.length, 7);
  assert.equal(s[0], "steady-late");
  assert.equal(s.at(-1), "steady-backfill");
  // The quiet room is read too: the old window gave it nothing, so it showed as having no data.
  assert.deepEqual(recent.get(quiet.id)?.map((c) => c.day), ["2024-07-10", "2024-07-09", "2024-07-08"]);
  // Another facility's rooms are never read.
  const other = room(facility(), "other");
  await store.saveRoom(other);
  await store.saveCheckin(entry(other, "2026-11-27", ms("2026-11-27")));
  assert.equal((await store.recentCheckins(f)).has(other.id), false);
  assert.equal((await store.recentCheckins(f, 3)).get(busy.id)?.length, 3);
});

test("openEventsBefore: open items before the day, oldest first; done ones are left in the database", async () => {
  const store = await open();
  const f = facility();
  await store.saveEvent(item(f, "open-old", "2026-10-01"));
  await store.saveEvent(item(f, "open-new", "2026-11-20", { roomId: "r1" }));
  await store.saveEvent(item(f, "done", "2026-11-10", { doneAt: ms("2026-11-11"), doneBy: "client" }));
  await store.saveEvent(item(f, "on-the-day", "2026-11-23"));
  await store.saveEvent(item(f, "later", "2026-12-01"));
  // Ticked and then unticked: toggleEvent clears doneAt, and the item is open again.
  const undone = item(f, "unticked", "2026-11-02", { doneAt: ms("2026-11-03"), doneBy: "client" });
  await store.saveEvent(undone);
  await store.saveEvent({ ...undone, doneAt: undefined, doneBy: undefined });
  // A stored null reads as open, as `!e.doneAt` read it.
  await store.saveEvent({ ...item(f, "null", "2026-11-05"), doneAt: null as unknown as undefined });
  const open_ = await store.openEventsBefore(f, "2026-11-23");
  assert.deepEqual(open_.map((e) => e.title), ["open-old", "unticked", "null", "open-new"]);
});

test("eventsForRoom: only that room's items from the day on", async () => {
  const store = await open();
  const f = facility();
  await store.saveEvent(item(f, "mine-past", "2026-08-01", { roomId: "r1" }));
  await store.saveEvent(item(f, "mine", "2026-11-01", { roomId: "r1" }));
  await store.saveEvent(item(f, "mine-done", "2026-11-02", { roomId: "r1", doneAt: 5 }));
  await store.saveEvent(item(f, "theirs", "2026-11-03", { roomId: "r2" }));
  await store.saveEvent(item(f, "facility-wide", "2026-11-04"));
  assert.deepEqual((await store.eventsForRoom("r1", f, "2026-09-01")).map((e) => e.title), ["mine", "mine-done"]);
});

test("reports and countReports: the newest few, the grower's approved ones, and how many there are", async () => {
  const store = await open();
  const f = facility();
  const report = (weekOf: string, status: Report["status"]): Report => ({ id: `${f}_${weekOf}`, facilityId: f, weekOf, status, behind: [], ahead: [], actions: [], exceptions: [], note: "", createdAt: 1 });
  const weeks = Array.from({ length: 15 }, (_, i) => addDays("2026-11-16", -7 * i));
  // The newest is a draft, so the consultant's newest and the grower's differ.
  for (const [i, w] of weeks.entries()) await store.saveReport(report(w, i === 0 ? "draft" : "approved"));
  assert.deepEqual((await store.reports(f, { limit: 1 })).map((r) => r.weekOf), ["2026-11-16"]);
  assert.deepEqual((await store.reports(f, { approved: true, limit: 1 })).map((r) => r.weekOf), ["2026-11-09"]);
  assert.deepEqual((await store.reports(f, { limit: 3 })).map((r) => r.weekOf), weeks.slice(0, 3));
  assert.equal((await store.reports(f)).length, 15);
  assert.equal((await store.reports(f, { approved: true })).length, 14);
  assert.equal(await store.countReports(f), 15);
  assert.equal(await store.countReports(f, { approved: true }), 14);
  assert.equal(await store.countReports(facility()), 0);
});

test("calls and countCalls: the newest few, the delivered ones, and two calls in one week the later first", async () => {
  const store = await open();
  const f = facility();
  const call = (heldOn: string, weekOf: string, delivered: boolean): CallNote => ({ id: `${f}_${heldOn}`, facilityId: f, heldOn, weekOf, internal: "", client: "", actions: [], approvedAt: delivered ? ms(heldOn) : undefined, createdAt: 1 });
  await store.saveCall(call("2026-11-05", "2026-11-02", true));
  await store.saveCall(call("2026-11-12", "2026-11-09", true));
  await store.saveCall(call("2026-11-10", "2026-11-09", true));
  await store.saveCall(call("2026-11-19", "2026-11-16", false));
  assert.deepEqual((await store.calls(f)).map((c) => c.heldOn), ["2026-11-19", "2026-11-12", "2026-11-10", "2026-11-05"]);
  assert.deepEqual((await store.calls(f, { limit: 2 })).map((c) => c.heldOn), ["2026-11-19", "2026-11-12"]);
  assert.deepEqual((await store.calls(f, { delivered: true, limit: 2 })).map((c) => c.heldOn), ["2026-11-12", "2026-11-10"]);
  assert.equal(await store.countCalls(f), 4);
  assert.equal(await store.countCalls(f, { delivered: true }), 3);
});

test("checkinsForRun: `through` stops the run at a day; without it the whole run is read", async () => {
  const store = await open();
  const f = facility();
  const r = room(f, "run");
  await store.saveRoom(r);
  await store.saveCheckin(entry(r, "2026-09-30", ms("2026-09-30"), { id: "before-flip" }));
  await store.saveCheckin(entry(r, "2026-10-05", ms("2026-10-05"), { id: "no-id-in-range" }));
  await store.saveCheckin(entry(r, "2026-10-20", ms("2026-10-20"), { id: "with-id", cycleId: "cyc1" }));
  await store.saveCheckin(entry(r, "2026-11-20", ms("2026-11-20"), { id: "with-id-later", cycleId: "cyc1" }));
  await store.saveCheckin(entry(r, "2026-10-21", ms("2026-10-21"), { id: "other-run", cycleId: "cyc0" }));
  const whole = await store.checkinsForRun(r.id, "cyc1", "2026-10-01", "2026-12-01");
  assert.deepEqual(whole.map((c) => c.id), ["with-id-later", "other-run", "with-id", "no-id-in-range"]);
  const week = await store.checkinsForRun(r.id, "cyc1", "2026-10-01", "2026-10-25", "2026-10-25");
  assert.deepEqual(week.map((c) => c.id), ["other-run", "with-id", "no-id-in-range"]);
});

test("schema: runs again on a store that has rows, a duplicate report week and no new indexes", async () => {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  // A store made before these indexes: drop them, then hold rows the
  // indexes must accept, including two reports for one week.
  for (const ix of ["checkins_room_day", "events_open", "task_ticks_facility_period", "sensor_series_facility_at", "sensor_series_room_at", "reports_facility_week", "call_notes_facility_week"]) await pg.exec(`DROP INDEX ${ix}`);
  await pg.query(`INSERT INTO reports (id, facility_id, week_of, data) VALUES ('a', 'f', '2026-11-16', '{}'), ('b', 'f', '2026-11-16', '{}')`);
  await pg.query(`INSERT INTO events (id, facility_id, date, data) VALUES ('e1', 'f', '2026-11-01', '{"doneAt": 1}'), ('e2', 'f', '2026-11-02', '{}')`);
  await pg.exec(SCHEMA);
  await pg.exec(SCHEMA);
  const { rows } = await pg.query<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`);
  const names = rows.map((r) => r.indexname);
  for (const ix of ["checkins_room_day", "events_open", "task_ticks_facility_period", "reports_facility_week", "call_notes_facility_week"]) assert.ok(names.includes(ix), ix);
  // The open-items index holds the open item only.
  await pg.exec(`SET enable_seqscan = off`);
  const plan = await pg.query<{ "QUERY PLAN": string }>(`EXPLAIN SELECT data FROM events WHERE facility_id = 'f' AND date < '2026-11-23' AND data->>'doneAt' IS NULL`);
  assert.match(plan.rows.map((r) => r["QUERY PLAN"]).join("\n"), /events_open/);
  await pg.close();
});
