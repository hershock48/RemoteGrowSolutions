import { test } from "node:test";
import assert from "node:assert/strict";
import { cellNumber, isCelsius, parseSensorCsv, parseWallTime, wallClockOf } from "../sensorcsv";
import { exportsForRoom, exportsOfRun, runSpan } from "../series";
import type { Cycle } from "../types";

/**
 * Sensor exports as the platforms write them (the audit of 2026-11-28):
 * Celsius, units in the cells, zoned and Unix times, day-first dates, split
 * date and time columns, quoted headers, and thinning that keeps a spike.
 */

const DETROIT = "America/Detroit";
const at = (y: number, mo: number, d: number, h: number, mi = 0) => Date.UTC(y, mo - 1, d, h, mi);

test("exports: a Celsius temperature is read as Celsius and stored in Fahrenheit", () => {
  const p = parseSensorCsv("Time,Air Temp (°C),RH (%)\n2026-11-14 06:00,24.0,60\n2026-11-14 06:15,25.5,59\n2026-11-14 06:30,26.5,58");
  assert.deepEqual(p.cols.temp, [75.2, 77.9, 79.7]);
  assert.deepEqual(p.units, { temp: "C" });
  assert.deepEqual(p.cols.rh, [60, 59, 58], "only the temperature is converted");
  for (const h of ["Temp_C", "Temperature ℃", "temp (C)", "Air temp, deg C", "Temperature Celsius"]) assert.ok(isCelsius(h, [], []), h);
  // Fahrenheit by its header stays, whatever its values, and says so, so the
  // chart does not judge a cold room's 40s again by their values.
  const f = parseSensorCsv("time,Temp (°F)\n2026-11-14 06:00,40\n2026-11-14 06:15,41\n2026-11-14 06:30,42");
  assert.deepEqual(f.cols.temp, [40, 41, 42]);
  assert.deepEqual(f.units, { temp: "F" });
  // No unit anywhere: under 45 is Celsius, a grow room's Fahrenheit is not touched.
  const bare = parseSensorCsv("time,temp\n2026-11-14 06:00,23.5\n2026-11-14 06:15,23.7\n2026-11-14 06:30,24.0");
  assert.deepEqual(bare.cols.temp, [74.3, 74.66, 75.2]);
  assert.deepEqual(bare.units, { temp: "C" });
  const warm = parseSensorCsv("time,temp\n2026-11-14 06:00,78.5\n2026-11-14 06:15,79\n2026-11-14 06:30,79.4");
  assert.deepEqual(warm.cols.temp, [78.5, 79, 79.4]);
  assert.deepEqual(warm.units, { temp: "F" });
  // No temperature column, no units.
  assert.equal(parseSensorCsv("time,vwc\n2026-11-14 06:00,45\n2026-11-14 06:15,46\n2026-11-14 06:30,47").units, undefined);
  // A leaf or water temperature is not the room's: the air temperature is drawn.
  const air = parseSensorCsv("time,Leaf Temp,Water Temp,Air Temp (°F)\n2026-11-14 06:00,72,66,78\n2026-11-14 06:15,72,66,79\n2026-11-14 06:30,73,66,80");
  assert.deepEqual(air.cols.temp, [78, 79, 80]);
});

test("exports: a unit inside a cell is dropped before the number is read", () => {
  assert.equal(cellNumber("24,5 °C", ";"), 24.5);
  assert.equal(cellNumber("24,5 ° C", ";"), 24.5);
  assert.equal(cellNumber("24,5°C", "\t"), 24.5);
  assert.equal(cellNumber("78 degF"), 78);
  assert.equal(cellNumber("58.2 %"), 58.2);
  assert.equal(cellNumber("1,150 ppm"), 1150);
  assert.equal(cellNumber("N/A"), null);
  assert.equal(cellNumber("-"), null);
  // A ; file with units in its cells: 24,5 °C was read as 245 and RH 60,1 % as 601.
  const p = parseSensorCsv("time;temp;rh\n2026-11-14 06:00;24,5 °C;60,1 %\n2026-11-14 06:15;25,0 °C;59,8 %\n2026-11-14 06:30;25,5 °C;59,0 %");
  assert.deepEqual(p.cols.temp, [76.1, 77, 77.9]);
  assert.deepEqual(p.cols.rh, [60.1, 59.8, 59]);
});

test("exports: a quoted header with a comma in it does not change how a ; file is split", () => {
  const p = parseSensorCsv('time;"Temp, °C";"Humidity, %"\n2026-11-14 06:00;24,5;60\n2026-11-14 06:15;25,0;59\n2026-11-14 06:30;25,5;58');
  assert.equal(p.error, undefined);
  assert.deepEqual(p.cols.temp, [76.1, 77, 77.9]);
  assert.deepEqual(p.cols.rh, [60, 59, 58]);
});

test("exports: a stamp with a zone, an offset or Unix seconds is moved onto the facility's clock", () => {
  // 11:30 UTC on Nov 14 is 06:30 in Michigan.
  assert.equal(parseWallTime("2026-11-14T11:30:00Z", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("2026-11-14T11:30:00.000Z", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("2026-11-14 11:30:00+00:00", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("2026-11-14T06:30:00-05:00", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime(String(Date.UTC(2026, 10, 14, 11, 30) / 1000), DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime(String(Date.UTC(2026, 10, 14, 11, 30)), DETROIT), at(2026, 11, 14, 6, 30));
  // In July Michigan is four hours behind.
  assert.equal(wallClockOf(Date.UTC(2026, 6, 1, 12), DETROIT), at(2026, 7, 1, 8));
  // A stamp with no zone is the clock the export printed, as before.
  assert.equal(parseWallTime("2026-11-14 06:30", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("2026-11-14 06:30:00 EST", DETROIT), at(2026, 11, 14, 6, 30));
  // A file read through, with the zone.
  const p = parseSensorCsv("timestamp,vwc\n2026-11-14T11:00:00Z,45\n2026-11-14T11:15:00Z,46\n2026-11-14T11:30:00Z,47", DETROIT);
  assert.equal(p.t[0], at(2026, 11, 14, 6, 0));
});

test("exports: an afternoon after an ISO date, and a 12-hour clock", () => {
  assert.equal(parseWallTime("2026-11-14 6:30 PM"), at(2026, 11, 14, 18, 30));
  assert.equal(parseWallTime("2026-11-14 12:05 AM"), at(2026, 11, 14, 0, 5));
  assert.equal(parseWallTime("11/14/2026 6:30 PM"), at(2026, 11, 14, 18, 30));
  // A zone name after the clock is not an AM: 12:30 stays half past noon.
  assert.equal(parseWallTime("2026-11-14 12:30:00 America/Detroit", DETROIT), at(2026, 11, 14, 12, 30));
});

test("exports: seconds with a fraction, and whatever a platform writes after the clock", () => {
  // fix/base read these; the first fix/charts reader refused the whole file.
  assert.equal(parseWallTime("11/14/2026 06:30:00.000", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("11/14/2026 6:30:00.000 PM", DETROIT), at(2026, 11, 14, 18, 30));
  const p = parseSensorCsv("Timestamp,VWC,EC\n11/14/2026 06:30:00.000,45,3.1\n11/14/2026 06:45:00.000,46,3.2\n11/14/2026 07:00:00.000,47,3.3", DETROIT);
  assert.equal(p.error, undefined);
  assert.deepEqual(p.t, [at(2026, 11, 14, 6, 30), at(2026, 11, 14, 6, 45), at(2026, 11, 14, 7)]);
  // A zone is a moment wherever it sits, and a tag after it is left unread.
  assert.equal(parseWallTime("2026-11-14T11:30:00Z[UTC]", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("11/14/2026 11:30:00Z", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("11/14/2026 11:30 +00:00", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("2026-11-14 06:30 GMT-0500", DETROIT), at(2026, 11, 14, 6, 30));
  assert.equal(parseWallTime("2026-11-14T11:30:00.000+0000", DETROIT), at(2026, 11, 14, 6, 30));
});

test("exports: a day-first file is read day first, and an impossible date is refused", () => {
  const p = parseSensorCsv("time,vwc\n14/11/2026 06:30,45\n14/11/2026 06:45,46\n15/11/2026 07:00,47");
  assert.deepEqual(p.t, [at(2026, 11, 14, 6, 30), at(2026, 11, 14, 6, 45), at(2026, 11, 15, 7)]);
  // Month first stays month first when nothing says otherwise.
  const us = parseSensorCsv("time,vwc\n11/12/2026 06:30,45\n11/12/2026 06:45,46\n11/13/2026 07:00,47");
  assert.equal(us.t[0], at(2026, 11, 12, 6, 30));
  // One stray day-first row in a month-first file is dropped, not followed:
  // following it made every other row impossible and refused the file.
  const stray = parseSensorCsv("time,vwc\n11/14/2026 06:30,45\n11/14/2026 06:45,46\n13/11/2026 07:00,47\n11/14/2026 07:15,48");
  assert.equal(stray.error, undefined);
  assert.deepEqual(stray.t, [at(2026, 11, 14, 6, 30), at(2026, 11, 14, 6, 45), at(2026, 11, 14, 7, 15)]);
  // No day past the 12th: the order that keeps the readings days apart, not months.
  const early = parseSensorCsv("time,vwc\n01/11/2026 06:30,45\n02/11/2026 06:30,46\n03/11/2026 06:30,47");
  assert.deepEqual(early.t, [at(2026, 11, 1, 6, 30), at(2026, 11, 2, 6, 30), at(2026, 11, 3, 6, 30)]);
  const earlyUs = parseSensorCsv("time,vwc\n11/01/2026 06:30,45\n11/02/2026 06:30,46\n11/03/2026 06:30,47");
  assert.deepEqual(earlyUs.t, [at(2026, 11, 1, 6, 30), at(2026, 11, 2, 6, 30), at(2026, 11, 3, 6, 30)]);
  // The 14th month does not roll into next February.
  assert.equal(parseWallTime("14/11/2026 06:30"), null);
  assert.equal(parseWallTime("2026-02-30 06:30"), null);
});

test("exports: a date column and a time column are read together", () => {
  const p = parseSensorCsv("Date,Time,VWC\n2026-11-14,06:00,45\n2026-11-14,06:15,46\n2026-11-14,06:30,47");
  assert.equal(p.error, undefined);
  assert.deepEqual(p.t, [at(2026, 11, 14, 6), at(2026, 11, 14, 6, 15), at(2026, 11, 14, 6, 30)]);
  assert.deepEqual(p.cols.wc, [45, 46, 47]);
  const us = parseSensorCsv("Date;Time;Temp;RH\n11/14/2026;6:00 PM;78;55\n11/14/2026;6:15 PM;78,5;55\n11/14/2026;6:30 PM;79;54");
  assert.equal(us.t[0], at(2026, 11, 14, 18));
  assert.deepEqual(us.cols.temp, [78, 78.5, 79]);
});

test("exports: a long file keeps every short excursion", () => {
  // A week of one-minute climate data with eight 5-minute spikes to 90 °F.
  const rows = ["time,temp,rh"];
  const start = Date.UTC(2026, 10, 14);
  const spikes = [600, 1837, 3074, 4311, 5548, 6785, 8022, 9259];
  for (let k = 0; k < 10080; k++) {
    const stamp = new Date(start + k * 60_000).toISOString().slice(0, 16).replace("T", " ");
    rows.push(`${stamp},${spikes.some((s) => k >= s && k < s + 5) ? 90 : (78 + Math.sin(k / 90)).toFixed(2)},55`);
  }
  const p = parseSensorCsv(rows.join("\n"));
  assert.ok(p.t.length <= 720, `${p.t.length}`);
  assert.equal(p.rows, 10080);
  for (const s of spikes) {
    const from = start + s * 60_000;
    assert.ok(p.t.some((t, i) => p.cols.temp[i] === 90 && t >= from && t < from + 5 * 60_000), `spike at minute ${s}`);
  }
  assert.ok(p.t.every((t, i) => i === 0 || t > p.t[i - 1]), "in time order");
});

test("exports belong to the run whose days they fall in, and the room page draws only the charted run's", () => {
  const run = (id: string, flipDate: string, status: "active" | "harvested", harvestedOn?: string): Cycle => ({ id, facilityId: "f", roomId: "r", genetic: "Gelato 41", flipDate, status, harvestedOn, createdAt: 0 });
  const first = run("c1", "2026-07-30", "harvested", "2026-10-01");
  const second = run("c2", "2026-10-08", "active");
  const today = "2026-11-28";
  const span = (id: string, from: string, to: string) => ({ id, from: Date.parse(`${from}T06:00:00Z`), to: Date.parse(`${to}T18:00:00Z`) });
  const spans = [span("new", "2026-11-25", "2026-11-27"), span("old", "2026-09-20", "2026-09-22"), span("gap", "2026-10-03", "2026-10-05"), span("both", "2026-09-30", "2026-10-09")];
  // The first run's export is drawn on its own page; the second run's on the room page.
  assert.deepEqual(exportsOfRun(spans, first, today).map((s) => s.id), ["old", "both"]);
  assert.deepEqual(exportsOfRun(spans, second, today).map((s) => s.id), ["new", "both"]);
  // The room page: the charted run's, and the one between runs, never the first run's alone.
  assert.deepEqual(exportsForRoom(spans, [first, second], second, today).map((s) => s.id), ["new", "gap", "both"]);
  assert.deepEqual(exportsForRoom(spans, [first, second], second, today, 1).map((s) => s.id), ["new"]);
  // A run's days run from midnight on the flip to the end of its last day.
  assert.deepEqual(runSpan(first, today), [Date.parse("2026-07-30T00:00:00Z"), Date.parse("2026-10-02T00:00:00Z")]);
  assert.equal(runSpan(second, today)[1], Date.parse("2026-11-29T00:00:00Z"));
});
