import type { Room } from "./types";

/**
 * The sample flower room on the public home page (components/SampleRoom),
 * drawn by the same components the app draws a real room with. It is made
 * up and is labelled as a sample wherever it shows. It follows the demo
 * facility's Flower 02 (lib/demo.ts): day 38 of 63, Gelato 41, runoff EC
 * drifting over its ceiling. It is smaller than the demo's rooms (three
 * benches, not six) so the drawing stays light on the page everyone loads
 * first. Nothing else reads it, and it is not the demo seed.
 */
export const SAMPLE_ROOM: Room = {
  id: "sample",
  facilityId: "sample",
  name: "Flower 02",
  kind: "flower",
  fixtureModel: "Fluence SPYDR 2p",
  fixtureCount: 12,
  canopySqft: 320,
  substrate: "Rockwool",
  containerGal: 1.6,
  plantsPerLight: 8,
  emittersPerPlant: 2,
  emitterGph: 0.5,
  vegDays: 21,
  flowerDays: 63,
  hvac: "",
  dehu: "",
  controller: "",
  sensorPlatform: "Aroya",
  genetics: "Gelato 41",
  targets: { tempF: [76, 82], rh: [55, 65], runoffEcMax: 4.5, runoffPct: [10, 20] },
  benches: 3,
  feedZones: 3,
  createdAt: 0,
};

/** Day of flower. */
export const SAMPLE_DAY = 38;

/** The newest of each reading, as the room page's gauges read them. */
export const SAMPLE_NOW = { tempF: 79.4, rh: 61, runoffEc: 5.1, runoffPct: 14.2 };
