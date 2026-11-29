import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA } from "../schema";
import { seedDemo } from "../demo";
import { addDays } from "../dates";
import type { CallNote, Report } from "../types";

/**
 * The demo's approved sample report agrees with the demo's own entries and
 * note, whichever day of the week the demo is loaded (2026-11-28).
 */
test("demo: the approved report says what its note says, on every day of the week", async () => {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  const q = { query: async (sql: string, params?: unknown[]) => ({ rows: (await pg.query(sql, params as never[])).rows as Record<string, unknown>[] }) };
  for (let i = 0; i < 7; i++) {
    const today = addDays("2026-11-23", i); // Monday to Sunday
    await seedDemo(q, today);
    const report = (await q.query(`SELECT data FROM reports WHERE facility_id = 'fac_demo001'`)).rows[0].data as Report;
    const call = (await q.query(`SELECT data FROM call_notes WHERE facility_id = 'fac_demo001'`)).rows[0].data as CallNote;
    const at = `seeded ${today}`;
    // Exceptions: Flower 02's runoff EC, and Flower 04 only when the note says so.
    const named = new Set(report.exceptions.map((x) => x.split(":")[0]));
    for (const room of named) assert.ok(room === "Flower 02" || room === "Flower 04", `${at}: unexpected exception for ${room}: ${report.exceptions.join(" | ")}`);
    assert.ok(named.has("Flower 02"), `${at}: Flower 02's drift is the note's subject`);
    assert.equal(named.has("Flower 04"), report.note.includes("Flower 04"), `${at}: ${report.exceptions.join(" | ")} / ${report.note}`);
    // The sentences the audit found wrong.
    const text = [...report.behind, ...report.ahead, ...report.actions.map((a) => a.text)].join("\n");
    assert.doesNotMatch(text, /day 0\b|check-in|three weekly|days after this week|(Flower 0\d)[^\n]*\(\1\)/, at);
    // The call's items are the actions the note points to, linked to the calendar.
    assert.ok(report.actions.some((a) => a.text.startsWith("Verify emitter delivery rates")), at);
    assert.ok(report.actions.some((a) => a.text.startsWith("Restore eight shots")), at);
    assert.ok(call.actions.filter((a) => a.due).every((a) => a.eventId?.startsWith("ev_demo")), at);
  }
  await pg.close();
});
