import type { Checkin, Cycle, Room } from "./types";
import type { Series } from "./chart";
import { addDays, diffDays, flowerDay } from "./dates";
import { closedByNextRun, isPhantomRun } from "./runs";

/**
 * Readings into chart series, and the overview figures (crop timeline,
 * quarter KPIs). All pure; the pages call these and draw.
 */

/** The check-ins that belong to one run, oldest first, with a flower day on each. */
export function runReadings(checkins: Checkin[], cycle: Cycle): { day: number; c: Checkin }[] {
  return checkins
    .filter((c) => c.cycleId === cycle.id || (c.cycleId === undefined && c.day >= cycle.flipDate && (!cycle.harvestedOn || c.day <= cycle.harvestedOn)))
    .map((c) => ({ day: c.dayOfFlower ?? flowerDay(cycle.flipDate, c.day) ?? 0, c }))
    .filter((r) => r.day > 0)
    .sort((a, b) => a.day - b.day || a.c.at - b.c.at);
}

/** How far back a room with no runs (veg, mother, clone) is charted, counted from its newest entry. */
export const DATED_WINDOW_DAYS = 60;

/**
 * The entries of a room that keeps no runs, oldest first, for the same charts
 * a run gets. With no flip to count from, `day` is days since `from`, the
 * first day of the window (datedFrom), and the chart labels it as a date.
 */
export function datedReadings(checkins: Checkin[], from: string): { day: number; c: Checkin }[] {
  return checkins
    .filter((c) => c.day >= from)
    .map((c) => ({ day: diffDays(from, c.day), c }))
    .sort((a, b) => a.day - b.day || a.c.at - b.c.at);
}

/** The first day of that window: 60 days up to the newest entry, or null with no entries. */
export function datedFrom(checkins: Checkin[]): string | null {
  const newest = checkins.reduce<string | null>((m, c) => (m === null || c.day > m ? c.day : m), null);
  return newest ? addDays(newest, -(DATED_WINDOW_DAYS - 1)) : null;
}

const pick = (rs: { day: number; c: Checkin }[], k: keyof Checkin) =>
  rs.filter((r) => typeof r.c[k] === "number").map((r) => ({ x: r.day, y: r.c[k] as number }));

/**
 * The smallest range each reading is drawn across, so steady readings draw
 * as a steady line and not as noise stretched to the chart's full height.
 */
export const MIN_SPAN = { ec: 0.5, pct: 5, tempF: 2, rh: 5, vpd: 0.2, co2: 100, dryback: 5 } as const;

/** Feed EC and runoff EC over the run. The gap between them is the story. */
export function ecSeries(rs: { day: number; c: Checkin }[], room: Room): Series[] {
  return [
    { name: "Runoff EC", points: pick(rs, "runoffEc"), slot: "primary", ceiling: room.targets.runoffEcMax, dots: true, minSpan: MIN_SPAN.ec },
    { name: "Feed EC", points: pick(rs, "feedEc"), slot: "secondary", band: room.targets.feedEc, dots: true, minSpan: MIN_SPAN.ec },
  ];
}

export function runoffSeries(rs: { day: number; c: Checkin }[], room: Room): Series[] {
  return [{ name: "Runoff %", points: pick(rs, "runoffPct"), slot: "primary", band: room.targets.runoffPct, dots: true, minSpan: MIN_SPAN.pct }];
}

export function tempSeries(rs: { day: number; c: Checkin }[], room: Room): Series[] {
  return [{ name: "Temperature °F", points: pick(rs, "tempF"), slot: "secondary", band: room.targets.tempF, dots: true, minSpan: MIN_SPAN.tempF }];
}

export function rhSeries(rs: { day: number; c: Checkin }[], room: Room): Series[] {
  return [{ name: "RH %", points: pick(rs, "rh"), slot: "third", band: room.targets.rh, dots: true, minSpan: MIN_SPAN.rh }];
}

/**
 * The dryback the grower types each day, as a percent. It has no target on
 * the room profile, so it draws without a band and no dot is called out.
 */
export function drybackSeries(rs: { day: number; c: Checkin }[]): Series[] {
  return [{ name: "Dryback %", points: pick(rs, "dryback"), slot: "third", dots: true, minSpan: MIN_SPAN.dryback }];
}

/* ------------------------------ sensor exports by run ------------------------------ */

/** A run's days in wall-clock milliseconds: midnight on the flip date to the end of its last day (today while it is on). */
export function runSpan(c: Cycle, today: string): [number, number] {
  const last = c.status === "harvested" && c.harvestedOn ? c.harvestedOn : today;
  return [Date.parse(`${c.flipDate}T00:00:00Z`), Date.parse(`${addDays(last, 1)}T00:00:00Z`)];
}

/** An export's first and last reading, wall clock, without the readings. */
export type ExportSpan = { id: string; from: number; to: number };

const meets = (s: ExportSpan, [a, b]: [number, number]) => s.from < b && s.to >= a;

/** The exports with a reading inside a run's days. One that straddles two runs belongs to both. */
export const exportsOfRun = <T extends ExportSpan>(spans: T[], run: Cycle, today: string): T[] => spans.filter((s) => meets(s, runSpan(run, today)));

/**
 * The exports the room page draws, newest upload first: those with readings
 * in the run it charts, and those in no run of the room at all (a veg room,
 * the days between runs). An export from an earlier run is drawn on that
 * run's own page, never on this run's axis, where it landed at day -65.
 */
export function exportsForRoom<T extends ExportSpan>(spans: T[], runs: Cycle[], charted: Cycle | null, today: string, n = 6): T[] {
  return spans.filter((s) => (charted && meets(s, runSpan(charted, today))) || !runs.some((c) => meets(s, runSpan(c, today)))).slice(0, n);
}

/* ------------------------------ compare ------------------------------ */

/** A genetic's name for matching: "Gelato #41" and "gelato 41" are the same strain. */
export const strainKey = (genetic: string): string => genetic.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The run to set beside this one on Compare: the newest finished run of the
 * same genetic, in any live flower room, that has entries to draw. Null when
 * there is none. Compare leaves archived rooms out, so their runs are not
 * offered: the link would promise a run the page does not draw.
 */
export function lastRunOfStrain(run: Cycle, cycles: Cycle[], withEntries: Set<string>, rooms: Room[]): Cycle | null {
  const key = strainKey(run.genetic);
  if (!key) return null;
  const live = new Set(rooms.filter((r) => r.kind === "flower" && !r.archivedAt).map((r) => r.id));
  return (
    cycles
      .filter((c) => c.id !== run.id && c.status === "harvested" && live.has(c.roomId) && strainKey(c.genetic) === key && withEntries.has(c.id))
      .sort((a, b) => (b.harvestedOn ?? b.flipDate).localeCompare(a.harvestedOn ?? a.flipDate))[0] ?? null
  );
}

/**
 * The room as a run is judged by. A finished run that kept the targets it
 * ended with is drawn against those, so changing the room's setpoints for the
 * next run does not turn its readings into alerts. A run that is on, or one
 * that ended before runs kept their targets, is drawn against today's.
 */
export function withRunTargets(room: Room, cycle: Cycle | null | undefined): Room {
  return cycle?.status === "harvested" && cycle.targets ? { ...room, targets: cycle.targets } : room;
}

/* ------------------------------ timeline ------------------------------ */

export type Timeline = {
  day: number;
  total: number;
  /** 0 to 1, clamped. */
  frac: number;
  harvestOn: string;
  /** Days past the planned harvest with the run still open. */
  over: number;
};

/**
 * The run's own planned harvest, when it falls after its flip. Runs started
 * before 2026-11-28 could store one before the flip; those read as if none
 * was typed, until it is corrected on the run's page.
 */
export const ownHarvest = (cycle: Cycle): string | undefined => (cycle.plannedHarvest && cycle.plannedHarvest > cycle.flipDate ? cycle.plannedHarvest : undefined);

/**
 * How many days a run is planned to last: to its own planned harvest when it
 * has one, else the room's flower duration. "Day 62 of 63" on a run planned
 * for 77 days read as a harvest due tomorrow.
 */
export function runDays(room: Room, cycle: Cycle): number {
  const planned = ownHarvest(cycle);
  return planned ? diffDays(cycle.flipDate, planned) + 1 : Math.max(1, room.flowerDays);
}

export function timeline(room: Room, cycle: Cycle, today: string): Timeline {
  const total = runDays(room, cycle);
  const day = flowerDay(cycle.flipDate, today) ?? 0;
  const harvestOn = ownHarvest(cycle) ?? addDays(cycle.flipDate, total - 1);
  const over = Math.max(0, diffDays(harvestOn, today));
  return { day, total, frac: Math.max(0, Math.min(1, day / total)), harvestOn, over };
}

/* ------------------------------ quarter KPIs ------------------------------ */

export type Quarter = { label: string; from: string; to: string };

export function quarterOf(day: string): Quarter {
  const y = +day.slice(0, 4);
  const q = Math.floor((+day.slice(5, 7) - 1) / 3);
  const from = `${y}-${String(q * 3 + 1).padStart(2, "0")}-01`;
  const to = addDays(q === 3 ? `${y + 1}-01-01` : `${y}-${String(q * 3 + 4).padStart(2, "0")}-01`, -1);
  return { label: `Q${q + 1} ${y}`, from, to };
}

export function previousQuarter(q: Quarter): Quarter {
  return quarterOf(addDays(q.from, -1));
}

export type Kpis = {
  quarter: Quarter;
  harvests: number;
  /** Mean grams per square foot across harvests that recorded a dry weight. */
  gPerSqft: number | null;
  /** Mean days from flip to harvest. */
  daysInFlower: number | null;
  /** Harvests that carried a dry weight, so the average is read with its sample. */
  weighed: number;
};

export function quarterKpis(cycles: Cycle[], rooms: Room[], quarter: Quarter): Kpis {
  // A run a double press closed before its own flip was never harvested. A
  // harvest typed before the flip was, and keeps its weight; it adds no days.
  const done = cycles.filter((c) => c.status === "harvested" && c.harvestedOn && !isPhantomRun(c) && c.harvestedOn >= quarter.from && c.harvestedOn <= quarter.to);
  const yields = done
    .map((c) => {
      const room = rooms.find((r) => r.id === c.roomId);
      const g = c.outcome?.dryGrams;
      return room && room.canopySqft > 0 && typeof g === "number" && g > 0 ? g / room.canopySqft : null;
    })
    .filter((v): v is number => v !== null);
  // A run closed by starting the next one has no harvest date of its own: its
  // length counted the empty room until the next flip.
  const days = done.filter((c) => !closedByNextRun(c)).map((c) => diffDays(c.flipDate, c.harvestedOn!) + 1).filter((n) => n > 0);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return { quarter, harvests: done.length, gPerSqft: mean(yields), daysInFlower: mean(days), weighed: yields.length };
}

/** Signed change, or null when either side is missing. */
export const delta = (now: number | null, before: number | null): number | null => (now === null || before === null ? null : now - before);
