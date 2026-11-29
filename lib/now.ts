import type { Checkin, Cycle, Room } from "./types";
import { addDays, diffDays, todayIn } from "./dates";
import { vpdKpa } from "./vpd";

/**
 * Where a room stands now, and whether each reading still counts. One rule
 * for every screen that shows a reading: Home's marks, the Rooms table, the
 * room's rings and the consultant home all read it from here, so no two of
 * them can give one reading two verdicts.
 *
 * THE RUN. A flower room's readings come from its current run only: entries
 * that carry the run's id, or that carry no run id and are dated on or after
 * the flip (entries saved before entries carried an id). A flower room with
 * no run has no current readings. Before this, a room emptied in October
 * kept its last run's flags into December, and a new run opened on the old
 * run's numbers. Veg, mother and clone rooms have no runs and keep every
 * entry.
 *
 * CURRENT. Data is due every weekday (lib/rules.ts). A reading is current
 * when it is from the last day an entry was due, or later. Today is not over,
 * so that day is the last weekday before today: Monday on a Tuesday, Friday
 * from Saturday to Monday. An older reading is shown with its date and age,
 * and never as in range.
 *
 * READING BY READING. An entry for a day can be partial (temperature in the
 * morning, runoff in the afternoon), so each reading is taken from the newest
 * entry that carries it, inside a week of the run's newest entry, the window
 * the rules use (README, review of 2026-11-16). Outside it a reading is no
 * reading at all. The dashboard loads a room's eight newest entries, which
 * always cover that week, so every screen sees the same readings. VPD is
 * worked out from the temperature and RH of one and the same entry, so it is
 * never a mix of two days.
 */

/** How far back from the newest entry a reading still counts as the room's current one. */
export const READING_WINDOW_DAYS = 7;

export const isWeekday = (day: string) => {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6;
};

/** The last day an entry was due by now: the last weekday before today. */
export function lastDueDay(today: string): string {
  let d = addDays(today, -1);
  for (let i = 0; i < 7 && !isWeekday(d); i++) d = addDays(d, -1);
  return d;
}

/** Whether a reading from `day` still speaks for the room today. */
export const isCurrent = (day: string, today: string) => day >= lastDueDay(today);

/** Entries (newest first) inside a week of the newest one: what the rules and the screens read. */
export function inWindow(entries: Checkin[]): Checkin[] {
  const newest = entries[0];
  return newest ? entries.filter((c) => diffDays(c.day, newest.day) <= READING_WINDOW_DAYS) : [];
}

/** The entries that belong to the room's current run, in the order given (newest first from the store). */
export function runEntries(room: Pick<Room, "kind">, cycle: Cycle | null | undefined, checkins: Checkin[]): Checkin[] {
  if (room.kind !== "flower") return checkins;
  if (!cycle || cycle.status !== "active") return [];
  return checkins.filter((c) => c.cycleId === cycle.id || (c.cycleId === undefined && c.day >= cycle.flipDate));
}

/**
 * The first day a run can be owed an entry: the flip, or the day the run or
 * its room was added to the app when that came later. A facility that comes
 * on board mid-flower records a flip weeks back, and was charged with every
 * weekday since. The moments are read on the facility's clock, or a run added
 * late in the evening would start on the next day.
 */
export function runStart(room: Pick<Room, "createdAt">, cycle: Pick<Cycle, "flipDate" | "createdAt">, timeZone = "UTC"): string {
  const added = (ms: number | undefined) => (typeof ms === "number" && ms > 0 ? todayIn(timeZone, new Date(ms)) : "");
  return [cycle.flipDate, added(cycle.createdAt), added(room.createdAt)].reduce((a, b) => (b > a ? b : a));
}

/** One reading: its value, the day it is from, and whether that day still counts. */
export type Reading = { v: number; day: string; current: boolean };

export type Now = {
  tempF?: Reading;
  rh?: Reading;
  vpd?: Reading;
  co2?: Reading;
  substrateWc?: Reading;
  substrateEc?: Reading;
  feedEc?: Reading;
  runoffEc?: Reading;
  runoffPct?: Reading;
  /**
   * The photo of the paper runoff sheet, when it is newer than any typed
   * runoff EC: the runoff was handed in, with no number on it to judge
   * (README, the round of 2026-11-28).
   */
  sheet?: { day: string; current: boolean };
  /** The newest day any entry came from. */
  day?: string;
};

const KEYS = ["tempF", "rh", "co2", "substrateWc", "substrateEc", "feedEc", "runoffEc", "runoffPct"] as const;

/** `entries` newest first, already cut to the run with runEntries. */
export function nowOf(entries: Checkin[], today: string): Now {
  const out: Now = {};
  const from = lastDueDay(today);
  const pool = inWindow(entries);
  const reading = (v: number, day: string): Reading => ({ v, day, current: day >= from });
  for (const k of KEYS) {
    const hit = pool.find((c) => typeof c[k] === "number");
    if (hit) out[k] = reading(hit[k] as number, hit.day);
  }
  const both = pool.find((c) => c.tempF !== undefined && c.rh !== undefined);
  const vpd = both ? vpdKpa(both.tempF, both.rh) : undefined;
  if (both && vpd !== undefined) out.vpd = reading(vpd, both.day);
  const sheet = pool.find((c) => !!c.sheetUrl);
  if (sheet && !(out.runoffEc && out.runoffEc.day >= sheet.day)) out.sheet = { day: sheet.day, current: sheet.day >= from };
  out.day = entries[0]?.day;
  return out;
}
