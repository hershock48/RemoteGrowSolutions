import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { byNeed, callLine, cardTone, countFrom, lastEntryLine, mailHref, platformFrom, plural, reportLine, roomLines, telHref, theyWrote, unjudgedLines, weekRange } from "../consultant";
import { nowOf } from "../now";
import type { RoomState } from "../rules";
import { forgetPasscode, heldPasscode, holdPasscode, makePasscode } from "../handover";
import { DEMO_NAME_TAKEN, FACILITY_TABLES, isDemoFacility, removeDemo, seedDemo } from "../demo";
import { todayIn } from "../dates";
import { SCHEMA } from "../schema";
import type { Flag, Summary } from "../rules";
import type { CallNote, Checkin, Facility, Report, Room } from "../types";

/**
 * The consultant home and new facilities (2026-11-28): the order of the
 * cards, the lines on them, the numbers taken from an inquiry, the passcode
 * hand-over, the demo's removal, and the one read of every facility that
 * must judge each one as its own dashboard does.
 */

type Q = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
async function memoryStore(): Promise<{ pg: PGlite; q: Q }> {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  return { pg, q: { query: async (sql, params) => ({ rows: (await pg.query(sql, params as never[])).rows as Record<string, unknown>[] }) } };
}

const sum = (missing: number, flagged: number, rooms = 4): Summary => ({ rooms, missing, flagged, onTarget: rooms - missing - flagged });

test("cards: missing rooms first, then rooms out of range, then by name, so quiet ones keep their place", () => {
  const cards = [
    { name: "Willow Farm", summary: sum(0, 0) },
    { name: "Acme 10", summary: sum(0, 1) },
    { name: "Birch", summary: sum(1, 0) },
    { name: "Acme 9", summary: sum(0, 1) },
    { name: "Cedar", summary: sum(2, 0) },
    { name: "aspen", summary: sum(0, 0) },
    { name: "Dune", summary: sum(1, 3) },
  ];
  assert.deepEqual(
    byNeed(cards).map((c) => c.name),
    ["Cedar", "Dune", "Birch", "Acme 9", "Acme 10", "aspen", "Willow Farm"]
  );
});

const room = (id: string, name: string, kind: Room["kind"] = "flower", archivedAt?: number) => ({ id, name, kind, archivedAt }) as Room;
const flag = (roomId: string, roomName: string, severity: Flag["severity"], code: string, text: string): Flag => ({ roomId, roomName, severity, code, text });

test("cards: one line per flower room that needs a look, its worst flag first, the rest counted", () => {
  const rooms = [room("r1", "Flower 01"), room("r2", "Flower 02"), room("r4", "Flower 04"), room("r10", "Flower 10"), room("v", "Veg", "veg"), room("old", "Flower 09", "flower", 1)];
  const flags = [
    flag("r2", "Flower 02", "attention", "runoff-ec", "Runoff EC 5.2 above the room's 4.5 ceiling."),
    flag("r2", "Flower 02", "attention", "overdue", '"Cup test" was due 4 days ago.'),
    flag("r2", "Flower 02", "info", "harvest-soon", "Planned harvest in 3 days."),
    flag("r4", "Flower 04", "missing", "stale", "No entry for 5 weekdays. The last one was Fri, Nov 20."),
    flag("r10", "Flower 10", "attention", "temp", "Temperature 86°F against 76 to 82."),
    flag("r1", "Flower 01", "info", "harvest-passed", "Planned harvest was 2 days ago."),
    flag("v", "Veg", "attention", "rh", "RH 80% against 65 to 75."),
    flag("old", "Flower 09", "missing", "stale", "No entry on Monday."),
  ];
  const { lines, rest } = roomLines(rooms, flags);
  assert.deepEqual(
    lines.map((l) => [l.roomName, l.tone, l.code, l.more]),
    [
      ["Flower 04", "miss", "stale", 0],
      ["Flower 02", "warn", "runoff-ec", 1],
      ["Flower 10", "warn", "temp", 0],
    ]
  );
  assert.equal(lines[0].text, "No entry for 5 weekdays. The last one was Fri, Nov 20.");
  assert.equal(rest, 0);
  // Veg rooms and archived rooms are not counted, so they get no line; info never does.
  assert.equal(roomLines(rooms, flags, 1).rest, 2);
  assert.deepEqual(roomLines(rooms, [flags[2], flags[5], flags[6]]).lines, []);
});

test("cards: the mark is never on target when nothing is running", () => {
  assert.equal(cardTone(sum(1, 1), true).tone, "miss");
  assert.equal(cardTone(sum(0, 2), true).tone, "warn");
  assert.equal(cardTone(sum(0, 0), true).tone, "ok");
  // The counts are the status rules' (facilitySummary): running rooms with something to judge, so none at all here.
  assert.deepEqual(cardTone(sum(0, 0, 0), false, true), { tone: "none", label: "No run on" });
  assert.deepEqual(cardTone(sum(0, 0, 0), false), { tone: "none", label: "No flower rooms yet" });
  assert.deepEqual(cardTone(sum(0, 0, 0), true, true), { tone: "none", label: "Nothing due yet" });
});

test("cards: a room whose readings are too old or missing is named, after the flagged ones", () => {
  const rooms = [room("r1", "Flower 01"), room("r2", "Flower 02"), room("r3", "Flower 03"), room("v", "Veg", "veg")];
  const states = new Map<string, RoomState>([
    ["r1", { tone: "stale", word: "Old reading" }],
    ["r2", { tone: "stale", word: "Partial data" }],
    ["r3", { tone: "warn", word: "Out of range" }],
    ["v", { tone: "stale", word: "Old reading" }],
  ]);
  const entry = (day: string, extra: Partial<Checkin>) => ({ id: `k${day}`, day, at: 1, ...extra }) as Checkin;
  // Today is Saturday, so Friday was the last day an entry was due.
  const today = "2026-11-28";
  const byRoom: Record<string, Checkin[]> = {
    r1: [entry("2026-11-27", { tempF: 78, feedEc: 2.4 }), entry("2026-11-24", { runoffEc: 3.1 })],
    r2: [entry("2026-11-27", { tempF: 78, runoffEc: 3.1 })],
  };
  const lines = unjudgedLines(rooms, states, (r) => nowOf(byRoom[r.id] ?? [], today), today);
  assert.deepEqual(
    lines.map((l) => [l.roomName, l.tone, l.code, l.text]),
    [
      ["Flower 01", "stale", "old-reading", "Old reading. The runoff reading is from Tue Nov 24, 4 days ago."],
      ["Flower 02", "stale", "partial-data", "Partial data. No feed reading in the week up to the latest entry, Fri Nov 27."],
    ]
  );
  const flags = [flag("r3", "Flower 03", "attention", "temp", "Temperature 86°F against 76 to 82."), flag("r1", "Flower 01", "attention", "rh", "RH 80% against 65 to 75.")];
  // A flagged room keeps its flag's line; the stale ones follow the flagged ones.
  assert.deepEqual(
    roomLines(rooms, flags, 3, lines).lines.map((l) => [l.roomName, l.code]),
    [
      ["Flower 01", "rh"],
      ["Flower 03", "temp"],
      ["Flower 02", "partial-data"],
    ]
  );
});

test("cards: plural words, the last entry, the last call", () => {
  assert.equal(plural(1, "flower room"), "1 flower room");
  assert.equal(plural(4, "flower room"), "4 flower rooms");
  assert.equal(plural(0, "light"), "0 lights");
  const entry = (day: string, at: number) => ({ day, at }) as Checkin;
  // By the day an entry is for: a Monday back-filled on Wednesday is not the latest.
  assert.equal(lastEntryLine([entry("2026-11-23", 900), entry("2026-11-27", 100), entry("2026-11-26", 999)], "2026-11-28"), "Latest entry Fri Nov 27.");
  assert.equal(lastEntryLine([], "2026-11-28"), "No entries yet.");
  assert.equal(lastEntryLine([entry("2025-12-30", 1)], "2026-01-02"), "Latest entry Tue Dec 30, 2025, 3 days ago.");
  const call = (heldOn: string, createdAt = 0) => ({ heldOn, createdAt }) as CallNote;
  assert.equal(callLine([call("2026-11-12"), call("2026-11-19")], "2026-11-28"), "Last call Thu Nov 19, 9 days ago.");
  assert.equal(callLine([call("2026-11-28")], "2026-11-28"), "Last call Sat Nov 28, today.");
  assert.equal(callLine([], "2026-11-28"), "No call written up yet.");
});

test("cards: the report line judges the last full week until it is approved, and never calls the week in progress late", () => {
  assert.equal(weekRange("2026-11-16"), "Nov 16 to 22");
  assert.equal(weekRange("2026-11-30"), "Nov 30 to Dec 6");
  assert.equal(weekRange("2026-12-28"), "Dec 28, 2026 to Jan 3, 2027");
  const rep = (weekOf: string, status: Report["status"]) => ({ id: `rep_${weekOf}`, weekOf, status }) as Report;
  // Saturday Nov 28: the last full week is Nov 16 to 22.
  assert.deepEqual(reportLine([], "2026-11-28"), { text: "No report for Nov 16 to 22 yet.", report: null });
  assert.equal(reportLine([rep("2026-11-16", "approved")], "2026-11-28").text, "The report for Nov 16 to 22 is approved.");
  assert.equal(reportLine([rep("2026-11-16", "draft")], "2026-11-28").text, "The report for Nov 16 to 22 is a draft.");
  // A report for the week that is ending, drafted early, counts once last week's is approved.
  assert.equal(reportLine([rep("2026-11-16", "approved"), rep("2026-11-23", "draft")], "2026-11-28").text, "The report for Nov 23 to 29 is a draft.");
  assert.equal(reportLine([rep("2026-11-16", "approved"), rep("2026-11-23", "approved")], "2026-11-28").report?.weekOf, "2026-11-23");
  // Before that, it never hides last week's: missing, or still a draft.
  assert.deepEqual(reportLine([rep("2026-11-23", "draft")], "2026-11-28"), { text: "No report for Nov 16 to 22 yet.", report: null });
  assert.equal(reportLine([rep("2026-11-23", "approved")], "2026-11-28").text, "No report for Nov 16 to 22 yet.");
  assert.equal(reportLine([rep("2026-11-16", "draft"), rep("2026-11-23", "draft")], "2026-11-28").report?.weekOf, "2026-11-16");
  // An older report does not stand in for last week's.
  assert.equal(reportLine([rep("2026-11-09", "approved")], "2026-11-28").text, "No report for Nov 16 to 22 yet.");
  // Monday Nov 30: last week is Nov 23 to 29.
  assert.equal(reportLine([rep("2026-11-16", "approved")], "2026-11-30").text, "No report for Nov 23 to 29 yet.");
});

test("inquiry to facility: one whole number fills the box, anything else leaves it empty with their words", () => {
  const cases: [string | undefined, string, string][] = [
    ["6", "6", ""],
    ["1,200", "1200", ""],
    [" 12 ", "12", ""],
    ["4 rooms", "4", "4 rooms"],
    ["about 40", "40", "about 40"],
    ["4 flower, 2 veg", "", "4 flower, 2 veg"],
    ["300 + 40 in veg", "", "300 + 40 in veg"],
    ["6 to 8", "", "6 to 8"],
    ["6-8", "", "6-8"],
    ["200-250", "", "200-250"],
    ["4,5", "", "4,5"],
    ["1.5k", "", "1.5k"],
    ["2k", "", "2k"],
    ["two", "", "two"],
    ["", "", ""],
    [undefined, "", ""],
  ];
  for (const [text, box, words] of cases) {
    assert.equal(countFrom(text), box, `countFrom(${JSON.stringify(text)})`);
    assert.equal(theyWrote(text), words, `theyWrote(${JSON.stringify(text)})`);
  }
});

test("inquiry to facility: the sensor platform the visitor chose", () => {
  assert.equal(platformFrom("Aroya"), "Aroya");
  assert.equal(platformFrom("TrolMaster only"), "TrolMaster");
  assert.equal(platformFrom("Other substrate sensors"), "Other");
  assert.equal(platformFrom("growlink"), "Growlink");
  assert.equal(platformFrom("None yet"), "");
  assert.equal(platformFrom(""), "");
  assert.equal(platformFrom(undefined), "");
});

test("inquiries: an email or phone is a link only when it is one plain address or number", () => {
  assert.equal(mailHref("marcus@example.com"), "mailto:marcus@example.com");
  assert.equal(mailHref(" o'neil.farms+grow@mail.example.co "), "mailto:o'neil.farms+grow@mail.example.co");
  // The visitor's text never sets the subject, the body or another recipient of the reply.
  for (const bad of ["rev@example.com?subject=Hello&body=Click%20here", "a@b.co&bcc=x@y.co", "a@b.co,other@x.com", "a%3Fsubject=x@b.co", "a@b.co#x", "two words@b.co", "a@b", "a@b.c", "", undefined]) assert.equal(mailHref(bad), null, String(bad));
  assert.equal(telHref("(555) 010-0144"), "tel:5550100144");
  assert.equal(telHref("+1 555 010 0144"), "tel:+15550100144");
  assert.equal(telHref("555.010.0144"), "tel:5550100144");
  assert.equal(telHref("555-0144"), "tel:5550144");
  assert.equal(telHref("(555) 010-0144 ext. 12"), "tel:5550100144");
  assert.equal(telHref("555 010 0144 x12"), "tel:5550100144");
  for (const bad of ["call after 5pm", "5", "555-01", "555-0100 or 555-0199", "1234567890123456", "+", "", undefined]) assert.equal(telHref(bad), null, String(bad));
});

test("hand-over: a made passcode is two different words and three digits, and memory holds one for one name", () => {
  for (let i = 0; i < 200; i++) assert.match(makePasscode(), /^[a-z]+-[a-z]+-[1-9]\d\d$/);
  // A source that always says the same still gives two different words.
  const [a, b] = makePasscode(() => 0).split("-");
  assert.notEqual(a, b);
  assert.equal(makePasscode(() => 0.999999).split("-")[2], "999");
  holdPasscode("pine-farm", "cedar-otter-427");
  assert.equal(heldPasscode("other-farm"), null);
  assert.equal(heldPasscode("pine-farm"), "cedar-otter-427");
  assert.equal(heldPasscode(), "cedar-otter-427");
  forgetPasscode();
  assert.equal(heldPasscode("pine-farm"), null);
  holdPasscode("pine-farm", "");
  assert.equal(heldPasscode(), null);
});

const count = async (q: Q, sql: string, params: unknown[] = []) => Number((await q.query(sql, params)).rows[0].n);

test("demo: a real database gets no made-up leads, and removing the demo takes everything of it", async () => {
  const { pg, q } = await memoryStore();
  const today = "2026-11-28";
  // A real inquiry, already in the inbox.
  await q.query(`INSERT INTO inquiries (id, created_at, data) VALUES ('inq_real1', 1, '{"id":"inq_real1","name":"Real Person","status":"new"}'::jsonb)`);
  await seedDemo(q, today, { leads: false });
  assert.equal(await count(q, `SELECT count(*)::int AS n FROM inquiries`), 1);
  // Where no database is attached the sample leads go into an empty inbox only.
  const { pg: pg2, q: q2 } = await memoryStore();
  await seedDemo(q2, today);
  assert.equal(await count(q2, `SELECT count(*)::int AS n FROM inquiries WHERE id LIKE 'inq_demo%'`), 2);
  // A rebuild on a real database takes out leads an older seed left.
  await seedDemo(q2, today, { leads: false });
  assert.equal(await count(q2, `SELECT count(*)::int AS n FROM inquiries`), 0);
  await pg2.close();

  const fac = (await q.query(`SELECT data FROM facilities WHERE slug = 'demo'`)).rows[0].data as Facility;
  assert.ok(isDemoFacility(fac));
  // Another facility's records stay.
  await q.query(`INSERT INTO facilities (id, slug, created_at, data) VALUES ('fac_keep', 'keep-farm', 2, '{"id":"fac_keep","slug":"keep-farm","passcodeSalt":"x"}'::jsonb)`);
  await q.query(`INSERT INTO rooms (id, facility_id, created_at, data) VALUES ('room_keep', 'fac_keep', 2, '{"id":"room_keep"}'::jsonb)`);
  assert.equal(await removeDemo(q), "removed");
  for (const t of FACILITY_TABLES) assert.equal(await count(q, `SELECT count(*)::int AS n FROM ${t} WHERE facility_id = $1`, [fac.id]), 0, t);
  assert.equal(await count(q, `SELECT count(*)::int AS n FROM facilities WHERE slug = 'demo'`), 0);
  assert.equal(await count(q, `SELECT count(*)::int AS n FROM rooms WHERE facility_id = 'fac_keep'`), 1);
  assert.equal(await count(q, `SELECT count(*)::int AS n FROM inquiries WHERE id = 'inq_real1'`), 1);
  assert.equal(await removeDemo(q), "none");
  await pg.close();
});

test("demo: a real facility that holds the name demo is never wiped by a load or a removal", async () => {
  const { pg, q } = await memoryStore();
  const real = { id: "fac_mx1abc", slug: "demo", name: "Demo Farms LLC", passcodeSalt: "a1b2" };
  assert.equal(isDemoFacility(real), false);
  await q.query(`INSERT INTO facilities (id, slug, created_at, data) VALUES ($1, 'demo', 1, $2::jsonb)`, [real.id, JSON.stringify(real)]);
  await q.query(`INSERT INTO rooms (id, facility_id, created_at, data) VALUES ('room_r', $1, 1, '{"id":"room_r"}'::jsonb)`, [real.id]);
  await assert.rejects(seedDemo(q, "2026-11-28"), { message: DEMO_NAME_TAKEN });
  assert.equal(await removeDemo(q), "other");
  assert.equal(await count(q, `SELECT count(*)::int AS n FROM rooms WHERE facility_id = $1`, [real.id]), 1);
  await pg.close();
});

test("the consultant home reads every facility at once and judges each one as its own dashboard does", async () => {
  const { pg, q } = await memoryStore();
  // The store opens its own database unless one is handed to it first.
  (globalThis as { __rgsDb?: Promise<Q> }).__rgsDb = Promise.resolve(q);
  const { store } = await import("../store");
  const { loadBoards, loadDashboard } = await import("../load");
  const today = todayIn("America/Detroit");
  await seedDemo(q, today);
  // A copy of the demo on Hawaii's clock, whose today and week can differ from Detroit's.
  const tables = ["facilities", ...FACILITY_TABLES];
  for (const t of tables) {
    const { rows } = await q.query(`SELECT * FROM ${t} WHERE ${t === "facilities" ? "id" : "facility_id"} = 'fac_demo001'`);
    for (const r of rows) {
      const row = JSON.parse(JSON.stringify(r).replaceAll("_demo", "_hix"));
      if (t === "facilities") Object.assign(row, { slug: "hawaii", data: { ...row.data, slug: "hawaii", timezone: "Pacific/Honolulu" } });
      const cols = Object.keys(row);
      await q.query(`INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map((c, i) => (c === "data" ? `$${i + 1}::jsonb` : `$${i + 1}`)).join(", ")})`, cols.map((c) => (c === "data" ? JSON.stringify(row[c]) : row[c])));
    }
  }
  // A facility with nothing in it, and an archived room (Flower 03) on the demo.
  await q.query(`INSERT INTO facilities (id, slug, created_at, data) VALUES ('fac_empty', 'empty', 3, '{"id":"fac_empty","slug":"empty","name":"Empty","timezone":"America/Chicago"}'::jsonb)`);
  await q.query(`UPDATE rooms SET data = jsonb_set(data, '{archivedAt}', '1') WHERE id = 'room_demo004'`);

  const facilities = await store.listFacilities();
  assert.equal(facilities.length, 3);
  const boards = await loadBoards(facilities);
  assert.deepEqual(
    boards.map((b) => b.facility.slug),
    facilities.map((f) => f.slug)
  );
  for (const b of boards) {
    const own = await loadDashboard(b.facility, todayIn(b.facility.timezone));
    assert.equal(b.today, todayIn(b.facility.timezone));
    assert.deepEqual(b.d.summary, own.summary, b.facility.slug);
    assert.deepEqual(b.d.flags, own.flags, b.facility.slug);
    assert.deepEqual(
      b.d.rooms.map((r) => r.id),
      own.rooms.map((r) => r.id)
    );
    for (const r of b.d.rooms) assert.deepEqual(b.d.recent.get(r.id) ?? [], own.recent.get(r.id) ?? [], r.id);
  }
  const by = (slug: string) => boards.find((b) => b.facility.slug === slug)!.d;
  assert.ok(by("demo").summary.missing >= 1 && by("demo").summary.flagged >= 1, "the demo has a missing room and one out of range");
  assert.deepEqual(by("empty").summary, { rooms: 0, onTarget: 0, flagged: 0, missing: 0 });
  // At most eight entries a room, newest first, and none from an archived room.
  const latest = await store.latestCheckinsOfAll();
  const per = new Map<string, number>();
  for (const c of latest) per.set(c.roomId, (per.get(c.roomId) ?? 0) + 1);
  assert.ok([...per.values()].every((n) => n <= 8));
  assert.equal(per.has("room_demo004"), false);
  assert.equal(per.has("room_hix004"), true);
  delete (globalThis as { __rgsDb?: unknown }).__rgsDb;
  await pg.close();
});
