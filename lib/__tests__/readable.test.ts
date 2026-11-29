import { test } from "node:test";
import assert from "node:assert/strict";
import { clockTicks, clockWords, darkSpans, describe, dotsOf, fmtTick, niceStep, pathOf, scale, tableOf, tableStepFor, thin, ticks, yDomain, type Pt, type Series, type XTick } from "../chart";
import { lastRunOfStrain, strainKey } from "../series";
import type { Cycle, Room } from "../types";

/**
 * The chart fixes of 2026-11-28: flat readings, tick labels that never
 * repeat, lighter paths, thinning that keeps a spike, and the chart in words.
 */

test("flat readings: a minSpan widens the range, and no two ticks print the same", () => {
  // One CO2 reading of 1100 used to give the axis 1099 1100 1100 1101 1101.
  const co2: Series = { name: "CO₂ ppm", points: [{ x: 1, y: 1100 }], minSpan: 100 };
  const d = yDomain([co2]);
  assert.ok(d[1] - d[0] >= 100, `span ${d[1] - d[0]}`);
  const step = niceStep(d[1] - d[0], 4);
  const labels = ticks(d, 4).map((v) => fmtTick(v, step));
  assert.equal(new Set(labels).size, labels.length, labels.join(" "));
  assert.ok(labels.every((l) => /^\d+$/.test(l)), labels.join(" "));

  // An export reading 4.10 to 4.16 mS/cm used to read 4.1 4.1 4.1 4.2.
  const ec: Series = { name: "EC", points: [4.1, 4.12, 4.16, 4.11].map((y, x) => ({ x, y })), minSpan: 0.5 };
  const e = yDomain([ec]);
  assert.ok(e[1] - e[0] >= 0.5);
  const es = niceStep(e[1] - e[0], 4);
  const el = ticks(e, 4).map((v) => fmtTick(v, es));
  assert.equal(new Set(el).size, el.length, el.join(" "));

  // Without a minSpan a flat line still gets room: 5% of its value either side.
  const flat = yDomain([{ name: "t", points: [{ x: 1, y: 80 }, { x: 2, y: 80 }] }]);
  assert.ok(flat[0] <= 76 && flat[1] >= 84, flat.join(" "));
  // A range near zero is widened above zero, never below it.
  const low = yDomain([{ name: "r", points: [{ x: 1, y: 0.5 }], minSpan: 5 }]);
  assert.equal(low[0], 0);
  assert.ok(low[1] >= 5);
});

test("tick labels carry the decimals their step needs", () => {
  assert.equal(fmtTick(4, 0.5), "4.0");
  assert.equal(fmtTick(4.5, 0.5), "4.5");
  assert.equal(fmtTick(1100, 50), "1100");
  assert.equal(fmtTick(1.25, 0.05), "1.25");
  assert.equal(fmtTick(-0.0000001, 0.2), "0.0");
  // A step finer than a thousandth still gets its digits: 0.0105 and 0.011 were both "0.011".
  for (const pts of [[0.01, 0.012], [0.0001, 0.0002]]) {
    const dom = yDomain([{ name: "s", points: pts.map((y, x) => ({ x, y })) }]);
    const st = niceStep(dom[1] - dom[0], 4);
    const labels = ticks(dom, 4).map((v) => fmtTick(v, st));
    assert.equal(new Set(labels).size, labels.length, labels.join(" "));
  }
  // Without a step, the old rounding.
  assert.equal(fmtTick(1099.6), "1100");
  assert.equal(fmtTick(4.14), "4.1");
});

test("paths are whole units, relative after the first point, with no drift", () => {
  const sx = scale([0, 10], [0, 1000]);
  const sy = scale([0, 1], [1000, 0]);
  const pts: Pt[] = [{ x: 0, y: 0.5 }, { x: 3.33333, y: 0.25 }, { x: 6.66666, y: 0.75 }, { x: 10, y: 0.5 }];
  const d = pathOf(pts, sx, sy);
  assert.equal(d, "M0 500l333 250l334-500l333 250");
  // Walking the relative steps lands on the rounded absolute positions.
  let x = 0;
  for (const m of d.matchAll(/l(-?\d+)/g)) x += +m[1];
  assert.equal(x, 1000);
  assert.equal(dotsOf([{ x: 5, y: 0.5 }], sx, sy), "M500 500h0.1");
});

test("thinning keeps every bucket's lowest and highest point, so a short spike survives", () => {
  // A week of one-minute readings with eight five-minute spikes.
  const pts: Pt[] = [];
  const spikes = [600, 1800, 3000, 4200, 5400, 6600, 7800, 9000];
  for (let k = 0; k < 10080; k++) pts.push({ x: k / 1440, y: spikes.some((s) => k >= s && k < s + 5) ? 90 : 78 + Math.sin(k / 90) });
  const out = thin(pts, 320);
  assert.ok(out.length <= 640, `${out.length}`);
  for (const s of spikes) assert.ok(out.some((p) => p.y === 90 && p.x >= s / 1440 && p.x < (s + 5) / 1440), `spike at ${s}`);
  // In x order, and a short series is left alone.
  assert.ok(out.every((p, i) => i === 0 || p.x >= out[i - 1].x));
  const few = pts.slice(0, 100);
  assert.equal(thin(few, 320), few);
});

test("the chart in words: count, days, range, latest, and what is outside", () => {
  const s: Series[] = [
    { name: "Runoff EC", ceiling: 4.5, points: [{ x: 31, y: 3.6 }, { x: 40, y: 4.6 }, { x: 52, y: 4.1 }] },
    { name: "Feed EC", band: [2.4, 2.8], points: [{ x: 31, y: 2.6 }, { x: 52, y: 2.7 }] },
    { name: "Empty", points: [] },
  ];
  assert.equal(
    describe(s, undefined, "mS/cm"),
    "Runoff EC: 3 readings from day 31 to day 52, 3.6 to 4.6 mS/cm, latest 4.1, 1 over the 4.5 ceiling. Feed EC: 2 readings from day 31 to day 52, 2.6 to 2.7 mS/cm, latest 2.7, all inside the 2.4 to 2.8 target."
  );
  assert.equal(describe([{ name: "CO₂ ppm", points: [{ x: 5, y: 1100 }] }]), "CO₂ ppm: 1 reading, 1100 on day 5.");
});

test("the numbers table: a row per day, a cell per series, and long lines grouped", () => {
  const rows = tableOf([
    { name: "A", ceiling: 3, points: [{ x: 2, y: 4 }, { x: 1, y: 2 }] },
    { name: "B", points: [{ x: 2, y: 5 }] },
  ]);
  assert.deepEqual(rows, [
    { x: 1, cells: [{ lo: 2, hi: 2, out: false }, null] },
    { x: 2, cells: [{ lo: 4, hi: 4, out: true }, { lo: 5, hi: 5, out: false }] },
  ]);
  // A day of quarter hours, grouped by six hours: four rows, each low to high.
  const day: Pt[] = Array.from({ length: 96 }, (_, k) => ({ x: 10 + k / 96, y: k }));
  const grouped = tableOf([{ name: "WC", points: day, dots: false }], 0.25);
  assert.equal(grouped.length, 4);
  assert.deepEqual(grouped[0].cells[0], { lo: 0, hi: 23, out: false });
  assert.deepEqual(grouped[3].cells[0], { lo: 72, hi: 95, out: false });
});

test("a few days of readings are ticked by the clock, with the day at midnight", () => {
  const day = (d: number) => `Day ${d}`;
  // The labels a chart shows: 0 a phone, 1 from 400px, 2 from 600px, 3 from 850px.
  const shown = (ts: XTick[], width: 0 | 1 | 2 | 3) => ts.filter((x) => (x.level ?? 0) <= width).map((x) => x.label);
  // Three days of an export on flower days 49 to 51: every six hours.
  const t = clockTicks([49, 51.99], day)!;
  assert.equal(t[0].label, "Day 49");
  assert.deepEqual(t.slice(0, 5).map((x) => x.label), ["Day 49", "06:00", "12:00", "18:00", "Day 50"]);
  // On a phone only the days stay; from 600px the noons join them.
  assert.deepEqual(shown(t, 0), ["Day 49", "Day 50", "Day 51"]);
  assert.deepEqual(shown(t, 2), ["Day 49", "12:00", "Day 50", "12:00", "Day 51", "12:00"]);
  assert.equal(shown(t, 3).length, 12);
  // A single day: every three hours, the day and noon kept on a phone.
  const one = clockTicks([20, 21], day)!;
  assert.equal(one.length, 9);
  assert.deepEqual(shown(one, 0), ["Day 20", "12:00", "Day 21"]);
  assert.deepEqual(shown(one, 1), ["Day 20", "06:00", "12:00", "18:00", "Day 21"]);
  // A day and a half: 13 labels on a laptop, 7 on a tablet, 4 on a phone.
  // Between 600 and 850px the 3-hour labels touched.
  const t36 = clockTicks([49, 50.5], day)!;
  assert.deepEqual([shown(t36, 3).length, shown(t36, 2).length, shown(t36, 1).length, shown(t36, 0).length], [13, 7, 4, 4]);
  // An export of under three hours had no x label at all.
  const short = clockTicks([49 + 6.25 / 24, 49 + 8.9 / 24], day)!;
  assert.equal(short.length, 11);
  assert.deepEqual(shown(short, 0), ["07:00", "08:00"]);
  assert.deepEqual(shown(short, 1), ["06:30", "07:00", "07:30", "08:00", "08:30"]);
  // Shorter than any step: the first and last reading are labelled.
  assert.deepEqual(clockTicks([49 + 391 / 1440, 49 + 394 / 1440], day)!.map((x) => x.label), ["06:31", "06:34"]);
  // Up to eight days, every day, thinned the same way.
  const week = clockTicks([49, 56], day)!;
  assert.equal(week.length, 8);
  assert.deepEqual(shown(week, 0), ["Day 49", "Day 53"]);
  assert.deepEqual(shown(week, 1), ["Day 49", "Day 51", "Day 53", "Day 55"]);
  // Past eight days the chart's own whole days are used.
  assert.equal(clockTicks([1, 30], day), undefined);
  // The table groups by the hour for two days, by the day for a month.
  assert.equal(tableStepFor(1.9), 1 / 24);
  assert.equal(tableStepFor(14), 1);
  assert.equal(clockWords(day)(49.25), "Day 49 06:00");
  assert.equal(clockWords(day)(50.999999), "Day 51 00:00");
});

test("compare: a strain is matched across spellings, and the last run of it with entries is found", () => {
  assert.equal(strainKey("Gelato #41"), strainKey("gelato 41"));
  const run = (id: string, genetic: string, status: "active" | "harvested", harvestedOn?: string, roomId = "r"): Cycle => ({ id, facilityId: "f", roomId, genetic, flipDate: "2026-06-01", status, harvestedOn, createdAt: 0 });
  const room = (id: string, extra: Partial<Room> = {}) => ({ id, kind: "flower", ...extra }) as Room;
  const rooms = [room("r"), room("gone", { archivedAt: 1 }), room("veg", { kind: "veg" })];
  const now = run("now", "Gelato 41", "active");
  const cycles = [now, run("old", "Gelato #41", "harvested", "2026-08-01"), run("newer", "gelato 41", "harvested", "2026-10-01"), run("other", "GMO", "harvested", "2026-11-01")];
  // The newest finished Gelato 41 has no entries, so the one before it is offered.
  assert.equal(lastRunOfStrain(now, cycles, new Set(["old", "other"]), rooms)?.id, "old");
  assert.equal(lastRunOfStrain(now, cycles, new Set(["old", "newer"]), rooms)?.id, "newer");
  assert.equal(lastRunOfStrain(now, cycles, new Set(), rooms), null);
  assert.equal(lastRunOfStrain(run("x", "", "active"), cycles, new Set(["old"]), rooms), null);
  // A run in an archived room is not offered: Compare does not draw it.
  const archived = [now, run("there", "Gelato 41", "harvested", "2026-11-20", "gone"), run("old", "Gelato 41", "harvested", "2026-08-01")];
  assert.equal(lastRunOfStrain(now, archived, new Set(["there", "old"]), rooms)?.id, "old");
});

test("a sensor export shades the room's nights from its light times", () => {
  // Lights on 06:00, off 18:00, over flower days 49 to 52.
  assert.deepEqual(darkSpans([49, 52], 360, 1080), [[49, 49.25], [49.75, 50.25], [50.75, 51.25], [51.75, 52]]);
  // Lights on overnight (20:00 to 08:00): dark through the day.
  assert.deepEqual(darkSpans([1, 2], 1200, 480), [[1 + 480 / 1440, 1 + 1200 / 1440].map((v) => Math.round(v * 1e6) / 1e6)]);
  assert.deepEqual(darkSpans([1, 2], 360, 360), []);
});
