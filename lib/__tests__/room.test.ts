import { test } from "node:test";
import assert from "node:assert/strict";
import { boxesFor, changeLine, changeWords, describePart, formValues, message, readNumbers, readSchedule, readTargets, roomChanges, staleParts, targetChanges } from "../roomform";
import { readsSame, typedBoxes, type Fields } from "../keeptyped";
import { TARGET_FIELDS } from "../site";
import type { Room } from "../types";

/**
 * The room form of 2026-11-28 (the room cluster): setpoints refused rather
 * than dropped, bounds a reading can have, a stale form that cannot put
 * another person's targets back, and the record of who changed the targets.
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
const post = (over: Record<string, string> = {}, of: Room | undefined = room) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...formValues(of), ...over })) if (!(k === "archived" && v === "")) fd.set(k, v);
  return fd;
};

test("room form: what the form draws reads back as the same room", () => {
  const fd = post();
  const t = readTargets(fd);
  assert.ok("targets" in t);
  assert.deepEqual(t.targets, room.targets);
  const s = readSchedule(fd);
  assert.ok("schedule" in s);
  assert.deepEqual(s.schedule, { ...room.schedule, p2: undefined });
  const n = readNumbers(fd);
  assert.ok("numbers" in n);
  assert.equal(n.numbers.fixtureCount, 16);
  assert.equal(n.numbers.flowerDays, 63);
  // A new room starts on the house targets and two half-gallon drippers.
  const fresh = formValues();
  assert.equal(fresh.tempLo, "76");
  assert.equal(fresh.runoffHi, "20");
  assert.equal(fresh.co2Lo, "");
  assert.equal(fresh.emittersPerPlant, "2");
  assert.equal(fresh.archived, undefined);
});

test("room form: half a target pair is refused with the pair named, never saved as nothing (RE09)", () => {
  const co2 = readTargets(post({ co2Lo: "800", co2Hi: "" }));
  assert.deepEqual(co2, { err: "pair-co2", at: "t-co2" });
  assert.equal(message("pair-co2"), "Give CO₂ both a low and a high, or clear both. Nothing was saved.");
  // RH with its high cleared used to keep the old pair in silence.
  assert.deepEqual(readTargets(post({ rhHi: "" })), { err: "pair-rh", at: "t-rh" });
  assert.equal(message("pair-rh"), "Give RH both a low and a high. Nothing was saved.");
  // A stored feed EC lost its whole target when only the high was cleared.
  assert.equal((readTargets(post({ feedEcHi: "" })) as { err: string }).err, "pair-feedEc");
  // Clearing both ends of an optional pair removes it; of a required one it is refused.
  const cleared = readTargets(post({ feedEcLo: "", feedEcHi: "" }));
  assert.ok("targets" in cleared && cleared.targets.feedEc === undefined);
  assert.equal((readTargets(post({ tempLo: "", tempHi: "" })) as { err: string }).err, "pair-tempF");
  assert.deepEqual(boxesFor("pair-co2"), ["co2Lo", "co2Hi"]);
});

test("room form: a setpoint outside what the reading can be is refused (RX18)", () => {
  assert.deepEqual(readTargets(post({ rhHi: "650" })), { err: "range-rh", at: "t-rh" });
  assert.equal(message("range-rh"), "RH takes numbers from 0 to 100 %. Nothing was saved.");
  assert.equal((readTargets(post({ feedEcLo: "-3" })) as { err: string }).err, "range-feedEc");
  assert.equal((readTargets(post({ runoffEcMax: "99" })) as { err: string }).err, "range-runoffEcMax");
  assert.equal(message("range-runoffEcMax"), "The runoff EC ceiling takes a number from 0 to 30 mS/cm. Nothing was saved.");
  assert.equal((readTargets(post({ vpdLo: "0.8", vpdHi: "12" })) as { err: string }).err, "range-vpd");
  // Junk from a hand-made request is refused the same way.
  assert.equal((readTargets(post({ co2Lo: "abc", co2Hi: "900" })) as { err: string }).err, "range-co2");
  // The bounds are the entry form's own for the same reading.
  const rh = TARGET_FIELDS.find((d) => d.key === "rh")!;
  assert.deepEqual([rh.min, rh.max], [0, 100]);
});

test("room form: common setpoints are taken as typed, and a pair typed high first is turned round (RE13)", () => {
  const t = readTargets(post({ feedEcLo: "2.25", feedEcHi: "2.75", ppfdLo: "875", ppfdHi: "1275", vpdLo: "1.12", vpdHi: "1.3", tempLo: "79", tempHi: "76.2", runoffEcMax: "4.25" }));
  assert.ok("targets" in t);
  assert.deepEqual(t.targets.feedEc, [2.25, 2.75]);
  assert.deepEqual(t.targets.ppfd, [875, 1275]);
  assert.deepEqual(t.targets.vpd, [1.12, 1.3]);
  assert.deepEqual(t.targets.tempF, [76.2, 79]);
  assert.equal(t.targets.runoffEcMax, 4.25);
  // The steps the form sets let those through.
  const step = (k: string) => Number(TARGET_FIELDS.find((d) => d.key === k)!.step);
  for (const [k, v] of [["feedEc", 2.25], ["ppfd", 875], ["co2", 1275], ["vpd", 1.12], ["tempF", 76.2], ["rh", 57.5], ["runoffEcMax", 4.25]] as const) {
    const d = TARGET_FIELDS.find((x) => x.key === k)!;
    const n = (v - d.min) / step(k);
    assert.ok(Math.abs(n - Math.round(n)) < 1e-6, `${k} ${v} fits step ${d.step}`);
  }
});

test("room form: a schedule needs its light times, and a phase begun needs its three parts", () => {
  assert.deepEqual(readSchedule(post({ lightsOn: "", lightsOff: "" })), { err: "lights", at: "schedule" });
  assert.deepEqual(readSchedule(post({ lightsOff: "07:00" })), { err: "lights", at: "schedule" });
  assert.deepEqual(readSchedule(post({ p1ShotMin: "" })), { err: "phase-p1", at: "phase-p1" });
  assert.deepEqual(readSchedule(post({ p2Start: "13:00" })), { err: "phase-p2", at: "phase-p2" });
  assert.match(message("phase-p2")!, /^P2 needs a first shot time/);
  // Nothing typed is no schedule; P2 left empty is no P2.
  const none = readSchedule(post({ lightsOn: "", lightsOff: "", p1Start: "", p1Shots: "", p1ShotMin: "", p1Every: "" }));
  assert.deepEqual(none, { schedule: undefined });
  const shot = readSchedule(post({ p1ShotMin: "1.33" }));
  assert.ok("schedule" in shot && shot.schedule?.p1?.shotMin === 1.33);
});

test("room form: a number box that is junk or below its floor is refused by name", () => {
  assert.deepEqual(readNumbers(post({ fixtureCount: "-4" })), { err: "number-fixtureCount", at: "f-fixtureCount" });
  assert.equal(message("number-fixtureCount"), "Fixtures takes a whole number of 0 or more. Nothing was saved.");
  assert.equal((readNumbers(post({ emitterGph: "x" })) as { err: string }).err, "number-emitterGph");
  assert.equal((readNumbers(post({ flowerDays: "0" })) as { err: string }).err, "number-flowerDays");
  const blank = readNumbers(post({ fixtureCount: "", flowerDays: "" }));
  assert.ok("numbers" in blank && blank.numbers.fixtureCount === 0 && blank.numbers.flowerDays === 63);
  assert.equal(message("nonsense"), undefined);
});

test("room form: a stale form names what the other save changed, apart from what this person changed (RE06)", () => {
  const drawn = formValues(room);
  // The consultant set temperature and feed EC after the grower opened the form.
  const theirs: Room = { ...room, targets: { ...room.targets, tempF: [74, 79], feedEc: [2.4, 2.8] } };
  const stored = formValues(theirs);
  // The grower changed the fixture model and, as it happens, feed EC too.
  const posted = { ...drawn, fixtureModel: "Gavita 1700e", feedEcLo: "2.3" };
  assert.deepEqual(staleParts(drawn, stored, posted), { taken: ["tempF"], both: ["feedEc"] });
  // "76" and "76.0" are the same number, not a change.
  assert.deepEqual(staleParts(drawn, stored, { ...drawn, tempLo: "76.0" }), { taken: ["tempF", "feedEc"], both: [] });
  // A save that changed nothing this form shows is no conflict.
  assert.deepEqual(staleParts(drawn, formValues({ ...room, updatedAt: 99 }), posted), { taken: [], both: [] });
  assert.equal(describePart("tempF", stored), "74 to 79 °F");
  assert.equal(describePart("lights", stored), "07:00 to 19:00");
  assert.equal(describePart("p1", stored), "07:00, 3 shots of 1.5 min, 30 min apart");
  assert.equal(describePart("co2", stored), "no target");
  assert.equal(describePart("runoffEcMax", stored), "4.5 mS/cm");
  assert.equal(describePart("archived", stored), "no");
});

/** The form's boxes as KeepTyped reads them: the archive box posts "yes" when ticked and nothing when not. */
const asFields = (v: Record<string, string>): Fields => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "archived" ? (x ? [x] : []) : [x]]));
const asValues = (f: Fields) => Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x[0] ?? ""]));

/**
 * A stale save as the browser makes it: the form drawn from `drawnRoom` and
 * typed into, refused, then drawn from `storedRoom` with KeepTyped's
 * typedOnly copy put back over it. Returns the parts the notice names and
 * what every box shows after.
 */
function roundTrip(drawnRoom: Room, storedRoom: Room, typed: Record<string, string>) {
  const drawn = formValues(drawnRoom);
  const posted = { ...drawn, ...typed };
  const copy = typedBoxes(asFields(drawn), asFields(posted));
  const stored = formValues(storedRoom);
  return { parts: staleParts(drawn, stored, posted), shown: { ...stored, ...asValues(copy) } };
}

test("room form: after a stale refusal each box shows what was typed in it, or the other save's value (RE06 review)", () => {
  // The consultant moved both ends of temperature; the grower typed only the low.
  const a = roundTrip(room, { ...room, targets: { ...room.targets, tempF: [73, 79] } }, { tempLo: "75" });
  assert.deepEqual(a.parts, { taken: [], both: ["tempF"] });
  assert.deepEqual([a.shown.tempLo, a.shown.tempHi], ["75", "79"]);
  // The consultant moved only the high and the grower only the low: both are kept.
  const b = roundTrip(room, { ...room, targets: { ...room.targets, tempF: [76, 80] } }, { tempLo: "74" });
  assert.deepEqual([b.shown.tempLo, b.shown.tempHi], ["74", "80"]);
  // One phase, two boxes: the consultant's minutes apart and the grower's shots.
  const c = roundTrip(room, { ...room, schedule: { ...room.schedule!, p1: { ...room.schedule!.p1!, everyMin: 35 } } }, { p1Shots: "4" });
  assert.deepEqual(c.parts, { taken: [], both: ["p1"] });
  assert.deepEqual([c.shown.p1Shots, c.shown.p1Every, c.shown.p1Start], ["4", "35", "07:00"]);
  // Retyping a number the same way is not typing it: their feed EC shows.
  const d = roundTrip(room, { ...room, targets: { ...room.targets, feedEc: [2.4, 2.8] } }, { feedEcLo: "2.20", hvac: "Mini splits" });
  assert.deepEqual(d.parts, { taken: ["feedEc"], both: [] });
  assert.deepEqual([d.shown.feedEcLo, d.shown.feedEcHi, d.shown.hvac], ["2.4", "2.8", "Mini splits"]);
  // The archive box: theirs when only they ticked it, and this person's when they untick it.
  assert.equal(roundTrip(room, { ...room, archivedAt: 5 }, { hvac: "x" }).shown.archived, "yes");
  assert.equal(roundTrip({ ...room, archivedAt: 5 }, { ...room, archivedAt: 5, dehu: "Quest" }, { archived: "" }).shown.archived, "");
});

test("room form: a copy put back after a failed send changes only the boxes typed in (RE06 review)", () => {
  // Typed while the room was 76 to 82, sent offline, then the consultant saved
  // 73 to 79 and the form was opened again: Put it back leaves their 73 to 79.
  const drawn = formValues(room);
  const copy = typedBoxes(asFields(drawn), asFields({ ...drawn, hvac: "Mini splits" }));
  assert.deepEqual(copy, { hvac: ["Mini splits"] });
  const now = formValues({ ...room, targets: { ...room.targets, tempF: [73, 79] } });
  const shown = { ...now, ...asValues(copy) };
  assert.deepEqual([shown.tempLo, shown.tempHi, shown.hvac], ["73", "79", "Mini splits"]);
  // The browser and the server read a box the same way.
  assert.ok(readsSame("2.2", "2.20") && readsSame(" Gavita ", "Gavita") && readsSame("76", "76.0"));
  assert.ok(!readsSame("", "0") && !readsSame("75", "76") && !readsSame("Gavita", "Fluence"));
  assert.deepEqual(typedBoxes({ archived: ["yes"] }, { archived: [] }), { archived: [] });
  assert.deepEqual(typedBoxes({ archived: ["yes"] }, { archived: ["yes"] }), {});
});

test("room form: a switch of kind and the archive box are recorded with the targets (RX08 review)", () => {
  assert.deepEqual(roomChanges(room, "flower", false), []);
  assert.deepEqual(roomChanges(room, "veg", false), ["Kind veg (was flower)"]);
  assert.deepEqual(roomChanges(room, "mom", true), ["Kind mother (was flower)", "Archived"]);
  assert.deepEqual(roomChanges({ ...room, archivedAt: 5 }, "flower", false), ["No longer archived"]);
  const at = Date.UTC(2026, 10, 28, 17);
  assert.equal(changeLine({ at, by: "client", what: [], other: ["Kind veg (was flower)"] }, "America/Detroit", "2026-11-28"), "Changed by the grower on Nov 28");
  assert.equal(changeLine({ at, by: "client", what: ["RH 50 to 70 % (was 55 to 65)"] }, "America/Detroit", "2026-11-28"), "Targets changed by the grower on Nov 28");
  assert.equal(changeWords({ at, by: "rgs", what: ["RH 50 to 70 % (was 55 to 65)"], other: ["Archived"] }), "RH 50 to 70 % (was 55 to 65); Archived");
});

test("room form: a save records which targets changed, in words (RX08)", () => {
  assert.deepEqual(targetChanges(room.targets, room.targets), []);
  assert.deepEqual(targetChanges(room.targets, { ...room.targets, runoffEcMax: 99 }), ["Runoff EC ceiling 99 mS/cm (was 4.5)"]);
  assert.deepEqual(targetChanges(room.targets, { ...room.targets, feedEc: undefined, co2: [800, 1200] }), ["CO₂ 800 to 1200 ppm (new)", "Feed EC removed (was 2.2 to 2.6 mS/cm)"]);
  assert.deepEqual(targetChanges(room.targets, { ...room.targets, tempF: [74, 79] }), ["Temperature 74 to 79 °F (was 76 to 82)"]);
  // Nov 28 in Michigan, from a save at 04:30 UTC on Nov 29.
  assert.equal(changeLine({ at: Date.UTC(2026, 10, 29, 4, 30), by: "client", what: [] }, "America/Detroit", "2026-11-30"), "Targets changed by the grower on Nov 28");
  assert.equal(changeLine({ at: Date.UTC(2025, 10, 29, 17), by: "rgs", what: [] }, "America/Detroit", "2026-11-30"), "Targets changed by the consultant on Nov 29, 2025");
});
