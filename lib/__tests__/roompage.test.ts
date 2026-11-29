import { test } from "node:test";
import assert from "node:assert/strict";
import { gaugeState, trendWord } from "../gauge";
import { evaluateRoom, outside } from "../rules";
import { buildSchedule } from "../schedule";
import type { Cycle, Room } from "../types";

/**
 * The room page of 2026-11-28 (the room cluster): rings with no setpoint and
 * their direction, a P1 before lights on, and the entry log judged by the
 * same rules as the flags.
 */

const room: Room = {
  id: "r1",
  facilityId: "f1",
  name: "Flower A",
  kind: "flower",
  fixtureModel: "Ion 720W",
  fixtureCount: 16,
  canopySqft: 800,
  substrate: "Coco",
  containerGal: 2,
  plantsPerLight: 4,
  emittersPerPlant: 2,
  emitterGph: 0.5,
  vegDays: 21,
  flowerDays: 63,
  hvac: "",
  dehu: "",
  controller: "",
  sensorPlatform: "Aroya",
  genetics: "Gelato 41",
  benches: 16,
  feedZones: 2,
  targets: { tempF: [76, 82], rh: [55, 65], runoffPct: [10, 20], feedEc: [2.2, 2.6], runoffEcMax: 4.5 },
  schedule: { lightsOn: "07:00", lightsOff: "19:00", p1: { start: "07:00", shots: 3, shotMin: 1.5, everyMin: 30 } },
  createdAt: 1,
};

/** The form as the browser would post it, with some boxes changed. */

test("gauge: a reading with no setpoint fills nothing, and the run's direction is named (RA23, RC10)", () => {
  assert.deepEqual(gaugeState({ value: 56 }), { tone: "none", fill: 0, band: null });
  assert.equal(gaugeState({ value: 79, range: [76, 82] }).tone, "ok");
  assert.equal(gaugeState({ value: 5.2, ceiling: 4.5 }).tone, "warn");
  assert.equal(gaugeState({}).tone, "miss");
  // Flower 02's runoff EC climbing against a 4.5 ceiling, then a flat run, then a falling RH.
  assert.equal(trendWord([4.6, 4.7, 4.8, 5.0, 5.1, 5.2], undefined, 4.5), "rising");
  assert.equal(trendWord([78, 78.2, 77.9, 78.1, 78], [76, 82]), null);
  assert.equal(trendWord([66, 64, 62, 61, 59], [55, 65]), "falling");
  assert.equal(trendWord([1, 2]), null);
});

test("schedule: a P1 that starts before lights on is the day's first shot, and says so (RL25)", () => {
  const b = buildSchedule({ lightsOn: "06:00", lightsOff: "18:00", p1: { start: "05:30", shots: 4, shotMin: 1, everyMin: 30 } }, 2, 0.5);
  assert.deepEqual(b.events.map((e) => e.on), ["05:30", "06:00", "06:30", "07:00"]);
  assert.deepEqual(b.events.map((e) => e.n), [1, 2, 3, 4]);
  assert.equal(b.events[0].rel, -30);
  assert.deepEqual(b.warnings, ["P1 starts 30 minutes before lights on."]);
  // The case the audit found worse: P1 five minutes early with an ordinary P2.
  const p2 = buildSchedule({ lightsOn: "06:00", lightsOff: "18:00", p1: { start: "05:55", shots: 3, shotMin: 2, everyMin: 20 }, p2: { start: "09:00", shots: 3, shotMin: 1, everyMin: 60 } }, 2, 0.5);
  assert.deepEqual(p2.events.map((e) => `${e.phase} ${e.on}`), ["P1 05:55", "P1 06:15", "P1 06:35", "P2 09:00", "P2 10:00", "P2 11:00"]);
  assert.deepEqual(p2.warnings, ["P1 starts 5 minutes before lights on."]);
  // A start in the dark nearer lights off is still after lights off, as before.
  const late = buildSchedule({ lightsOn: "06:00", lightsOff: "18:00", p2: { start: "19:00", shots: 1, shotMin: 2, everyMin: 0 } }, 2, 0.5);
  assert.equal(late.events[0].rel, 13 * 60);
  assert.ok(late.warnings.includes("The last shot ends after lights off."));
});

test("entry log: a reading is outside by the same rules the flags use (RC15)", () => {
  const t = room.targets;
  assert.equal(outside("runoffEc", 5.2, t), "above");
  assert.equal(outside("runoffEc", 4.5, t), undefined, "at the ceiling is not over it");
  assert.equal(outside("tempF", 88, t), "above");
  assert.equal(outside("tempF", 76, t), undefined, "a range is inclusive");
  assert.equal(outside("rh", 50, t), "below");
  assert.equal(outside("co2", 400, t), undefined, "no CO₂ target, nothing to judge");
  assert.equal(outside("feedEc", 2.9, t), "above");
  // The same entry flagged by evaluateRoom is marked by outside, reading by reading.
  // The entry sits in a run that is on: since the status cluster's RL02 the
  // rules read the current run only, and a room with no run has no reading flags.
  const run: Cycle = { id: "run1", facilityId: "f1", roomId: "r1", genetic: "GMO", flipDate: "2026-11-27", status: "active", createdAt: Date.parse("2026-11-27T15:00:00Z") };
  const entry = { id: "c1", facilityId: "f1", roomId: "r1", cycleId: "run1", at: 1, day: "2026-11-27", observations: "", submittedBy: "client", tempF: 88, rh: 60, runoffEc: 5.2, feedEc: 2.4 } as const;
  const flags = evaluateRoom({ room, cycle: run, checkins: [entry], events: [], today: "2026-11-28" }).map((f) => f.code).sort();
  const marked = (["tempF", "rh", "runoffEc", "feedEc"] as const).filter((k) => outside(k, entry[k], t)).map((k) => ({ tempF: "temp", rh: "rh", runoffEc: "runoff-ec", feedEc: "feed-ec" })[k]).sort();
  assert.deepEqual(marked, flags);
});
