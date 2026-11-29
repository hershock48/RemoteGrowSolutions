import { test } from "node:test";
import assert from "node:assert/strict";
import { drawing, drawingSize, drawingWords, specFromQuery, specOf, specQuery } from "../roomdrawing";
import type { Room } from "../types";

/**
 * The room drawing of 2026-11-28 (the room cluster): words that carry the
 * profile's own counts, and a picture drawn once and served as an image.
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

test("room drawing: the words carry the profile's own counts, never the stand-ins (RA08)", () => {
  const big = drawingWords({ ...room, benches: 16, fixtureCount: 16, plantsPerLight: 4, feedZones: 2 }, { lit: false });
  assert.equal(big.label, "Flower A: 16 benches (12 drawn), 16 lights, about 64 plants, 2 feed zones, lights off.");
  assert.match(big.caption, /^16 benches \(12 drawn\) · 16 lights · about 64 plants · 2 feed zones · 800 sq ft · lights off now\. Drawn from the room profile; drip lines/);
  const blank = drawingWords({ ...room, name: "Flower B", benches: undefined, fixtureCount: 0, plantsPerLight: 4, feedZones: undefined, canopySqft: 0 }, {});
  assert.equal(blank.label, "Flower B: benches not recorded, lights not recorded, feed zones not recorded. The drawing uses a stand-in for what is not recorded.");
  assert.equal(blank.caption, "Benches not recorded · lights not recorded · feed zones not recorded. Drawn from the room profile, with a stand-in for what is not recorded.");
  // Plants are only counted from fixtures the profile has: 4 a light of 8 invented lights is not 32 plants.
  assert.doesNotMatch(blank.label, /plants/);
  assert.match(drawingWords({ ...room, benches: 1, feedZones: 1 }, { progress: 0.5 }).caption, /1 bench · .* 1 feed zone · .*; the plants are sized to the day of flower\.$/);
});

test("room drawing: an address anybody can type is held to what the drawing can show", () => {
  const spec = specOf(room, { tone: "warn", progress: 0.4321, lit: true });
  assert.deepEqual(specFromQuery(new URLSearchParams(specQuery(spec))), { ...spec, progress: 0.43 });
  const wild = specFromQuery(new URLSearchParams("b=900&l=-4&n=abc&z=40&t=<script>&g=7&lit=maybe&c=1"));
  assert.deepEqual(wild, { benches: 12, lights: 1, plants: 0, zones: 12, compact: true, progress: 1, lit: undefined, tone: "none" });
  const { svg, width, height } = drawing(wild);
  assert.ok(!svg.includes("script"));
  assert.deepEqual(drawingSize(wild), { width, height });
});

test("room drawing: one bench, plant and light drawn once and placed, at the size the page holds for it (RF02)", () => {
  for (const o of [{}, { compact: true }, { tone: "miss" as const, lit: false, progress: 0.9 }]) {
    const spec = specOf(room, o);
    const d = drawing(spec);
    assert.deepEqual(drawingSize(spec), { width: d.width, height: d.height });
    // Twelve benches drawn from the sixteen typed: one bench shape, twelve placed.
    assert.equal(d.svg.match(/href="#bench"/g)?.length, 12);
    assert.equal((d.svg.match(/<g id="/g) ?? []).length, 4);
    assert.ok(d.svg.length < 12000, `${d.svg.length} characters`);
  }
  // No data: the floor edge is dashed as well as coloured.
  assert.match(drawing(specOf(room, { tone: "miss" })).svg, /stroke-dasharray="7 5"/);
  assert.doesNotMatch(drawing(specOf(room, { tone: "warn" })).svg, /stroke-dasharray/);
  // The room's name and words never go into the picture.
  assert.doesNotMatch(drawing(specOf({ ...room, name: "<b>Flower</b>" }, {})).svg, /Flower/);
});
