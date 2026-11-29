import type { Checkin, Cycle } from "./types";
import { addDays, diffDays, flowerDay, fmtShortDate, isISODate } from "./dates";

/**
 * The rules for a run's dates, in one place: what Start the run, Record the
 * harvest, Correct this run and a moved calendar milestone may write, and
 * which entries a run's flip claims. Pure, so the tests can hold them.
 *
 * Until 2026-11-28 none of this was checked. A double press on Start the run
 * closed the run it had just started, dated the day before its own flip. A
 * tab drawn before somebody else's start closed their run. A harvest could be
 * dated before the flip, and nothing could correct a date once it was in.
 */

/** No run is longer than this, flip to harvest. It catches a mistyped year (2020 for 2026) and still takes a run left open for months. */
export const RUN_MAX_DAYS = 365;

/**
 * Harvested before its own flip, so it has no days at all. A double press on
 * Start the run used to leave one, closed the day before its flip. Record
 * the harvest used to take any date, so a typed harvest can be one too.
 */
export const isVoidRun = (c: Cycle): boolean => c.status === "harvested" && !!c.harvestedOn && c.harvestedOn < c.flipDate;

/**
 * Closed by starting the next run. Before 2026-11-28, Start the run closed a
 * run that was still on, dated its harvest the day before the new flip and
 * wrote no outcome. Record the harvest always writes one. So the harvest date
 * of such a run is the day before the next run began, not the day it was cut,
 * and its length says nothing about days in flower.
 */
export const closedByNextRun = (c: Cycle): boolean => c.status === "harvested" && c.outcome === undefined;

/**
 * A run that was never harvested: no days, and closed by a start rather than
 * by Record the harvest. A harvest typed before its flip went through Record
 * the harvest, so it carries an outcome and still counts as a harvest.
 */
export const isPhantomRun = (c: Cycle): boolean => isVoidRun(c) && closedByNextRun(c);

/** The dates a check is run on. */
export type RunDates = Pick<Cycle, "flipDate" | "status"> & { id?: string; plannedHarvest?: string; harvestedOn?: string };

/**
 * Whether two versions of a run hold the same days. A correction that keeps
 * them (a genetic, a dry weight, a planned harvest) moves no entry, and is
 * not refused for dates another run already shares with it.
 */
export const sameDays = (a: RunDates, b: RunDates): boolean => a.flipDate === b.flipDate && a.status === b.status && (a.status === "active" || a.harvestedOn === b.harvestedOn);

/** The days a run holds: flip to harvest, or from the flip on while it is on. */
function held(c: RunDates): [string, string] {
  return [c.flipDate, c.status === "active" ? "9999-12-31" : (c.harvestedOn ?? c.flipDate)];
}

/**
 * The first of the room's other runs these dates run into, if any. A run may
 * flip on the day the run before it was harvested. It may not share any other
 * day with another run, or flip on the same day as one. A run with no days
 * (isVoidRun) holds nothing.
 */
export function overlapping(run: RunDates, others: Cycle[]): Cycle | null {
  const [a, b] = held(run);
  for (const o of others) {
    if (o.id === run.id || isVoidRun(o)) continue;
    const [c, d] = held(o);
    if (a === c || (a < d && c < b)) return o;
  }
  return null;
}

export type RunField = "flipDate" | "plannedHarvest" | "harvestedOn" | "dryGrams";

export type RunErr =
  | "flip-date"
  | "flip-future"
  | "flip-old"
  | "harvest-date"
  | "harvest-before-flip"
  | "harvest-future"
  | "planned-date"
  | "planned-before-flip"
  | "planned-far"
  | "overlap"
  | "grams"
  | "running"
  | "closed"
  | "changed"
  | "kept";

export type RunProblem = { err: RunErr; field: RunField; with?: string };

/**
 * What is wrong with a run's dates, or null. `others` are the room's other
 * runs. A run that is on is judged up to today; a finished one up to its
 * harvest. The planned harvest is optional and only judged when given.
 */
export function checkRun(run: RunDates, today: string, others: Cycle[] = []): RunProblem | null {
  const { flipDate: flip, plannedHarvest: planned, harvestedOn: cut } = run;
  if (!isISODate(flip)) return { err: "flip-date", field: "flipDate" };
  if (flip > today) return { err: "flip-future", field: "flipDate" };
  if (run.status === "harvested") {
    if (!isISODate(cut)) return { err: "harvest-date", field: "harvestedOn" };
    if (cut < flip) return { err: "harvest-before-flip", field: "harvestedOn" };
    if (cut > today) return { err: "harvest-future", field: "harvestedOn" };
  }
  const end = run.status === "harvested" && cut ? cut : today;
  if (diffDays(flip, end) + 1 > RUN_MAX_DAYS) return { err: "flip-old", field: "flipDate" };
  if (planned) {
    if (!isISODate(planned)) return { err: "planned-date", field: "plannedHarvest" };
    if (planned <= flip) return { err: "planned-before-flip", field: "plannedHarvest" };
    if (diffDays(flip, planned) + 1 > RUN_MAX_DAYS) return { err: "planned-far", field: "plannedHarvest" };
  }
  const clash = overlapping(run, others);
  if (clash) return { err: "overlap", field: run.status === "harvested" && clash.flipDate > flip ? "harvestedOn" : "flipDate", with: clash.id };
  return null;
}

/** The box each refusal is shown beside. A refusal of the whole form has none. */
export const RUN_ERR_FIELD: Partial<Record<string, RunField>> = {
  "flip-date": "flipDate",
  "flip-future": "flipDate",
  "flip-old": "flipDate",
  "harvest-date": "harvestedOn",
  "harvest-before-flip": "harvestedOn",
  "harvest-future": "harvestedOn",
  "planned-date": "plannedHarvest",
  "planned-before-flip": "plannedHarvest",
  "planned-far": "plannedHarvest",
  grams: "dryGrams",
};

/** "Sep 1 to Nov 22", or "from Nov 20, still on". */
export function runSpan(c: Cycle, today?: string): string {
  return c.status === "active" ? `from ${fmtShortDate(c.flipDate, today)}, still on` : `${fmtShortDate(c.flipDate, today)} to ${c.harvestedOn ? fmtShortDate(c.harvestedOn, today) : "?"}`;
}

/**
 * The sentence for a refusal, or null for a code that is not ours. `run` is
 * the run the form was about; `other` is the run a date ran into.
 */
export function runErrText(err: string | undefined, ctx: { run?: Cycle | null; other?: Cycle | null; today?: string } = {}): string | null {
  const { run, other, today } = ctx;
  switch (err) {
    case "flip-date":
      return "Enter the flip date.";
    case "flip-future":
      return "The flip date cannot be after today.";
    case "flip-old":
      return "That flip date makes the run longer than a year. Check the year.";
    case "harvest-date":
      return "Enter the harvest date.";
    case "harvest-before-flip":
      return run ? `The harvest date has to be on or after the flip, ${fmtShortDate(run.flipDate, today)}.` : "The harvest date has to be on or after the flip date.";
    case "harvest-future":
      return "The harvest date cannot be after today.";
    case "planned-date":
      return "Enter the planned harvest as a date, or leave it blank.";
    case "planned-before-flip":
      return "The planned harvest has to be after the flip date.";
    case "planned-far":
      return "That planned harvest is more than a year after the flip. Check the year.";
    case "overlap":
      return other ? `Those dates run into ${other.genetic || "another run"}, ${runSpan(other, today)}, in this room.` : "Those dates run into another run in this room.";
    case "grams":
      return "Enter the dry weight in grams, or leave it blank.";
    case "running":
      return "This room already has a run on, so nothing was started. Record its harvest first.";
    case "closed":
      return run?.harvestedOn ? `This run was already closed on ${fmtShortDate(run.harvestedOn, today)}. Nothing was changed.` : "This run was already closed. Nothing was changed.";
    case "changed":
      // KeepTyped puts the typing back in the boxes the run still has, so the line asks for a check, not a fresh start.
      return run?.status === "active"
        ? "This run was put back on after the page was opened, so nothing was saved. Check each box before you save again."
        : "This run was closed after the page was opened, so nothing was saved. Check each box before you save again.";
    case "kept":
      return "This run has entries, or a dry weight or note from its harvest, so it was not removed.";
  }
  return null;
}

/**
 * What a run's page says about dates nobody chose, or null: a run with no
 * days, or one closed by starting the next. A double press is named only
 * when the dates are the ones it left. `removable` adds that it can go.
 */
export function runNote(c: Cycle, ctx: { today?: string; removable?: boolean } = {}): string | null {
  const day = (d: string) => fmtShortDate(d, ctx.today);
  if (isVoidRun(c)) {
    if (isPhantomRun(c) && c.harvestedOn === addDays(c.flipDate, -1)) {
      return `This run was closed the day before its own flip, so it has no days. A double press on Start the run used to leave a run like this.${ctx.removable ? " It holds nothing, so it can be removed under Correct this run." : ""}`;
    }
    return `Its harvest date, ${day(c.harvestedOn!)}, is before its flip, ${day(c.flipDate)}, so it has no days. Either date can be corrected under Correct this run.${ctx.removable ? " The run holds nothing, so it can also be removed there." : ""}`;
  }
  if (closedByNextRun(c)) return "This run was closed when the next run in the room was started, so its harvest date is the day before that flip. If it was cut earlier, correct the harvest date and add the dry weight.";
  return null;
}

/** Nothing a person recorded is on the run: no entry, and no dry weight or note from its harvest. Only then can it be removed. */
export const holdsNothing = (c: Cycle, entries: number): boolean => entries === 0 && !c.outcome?.dryGrams && !c.outcome?.note;

/**
 * The run that starting `run` closed, set back on, when it can be. Before
 * 2026-11-28 a tab drawn before somebody else's start closed the run that
 * was on, dated the day before the new flip, with no outcome. Removing the
 * run that tab started puts the closed one back on, if its dates still pass.
 * A run with the same flip is the other half of a double press, so it stays
 * closed.
 */
export function reopenable(run: Cycle, others: Cycle[], today: string): Cycle | null {
  if (run.status !== "active") return null;
  const day = addDays(run.flipDate, -1);
  const closed = others.find((o) => o.id !== run.id && o.roomId === run.roomId && closedByNextRun(o) && o.harvestedOn === day && o.flipDate !== run.flipDate);
  if (!closed) return null;
  const back: Cycle = { ...closed, status: "active" };
  delete back.harvestedOn;
  const rest = others.filter((o) => o.id !== run.id && o.id !== closed.id && o.roomId === run.roomId);
  // Its planned harvest is left out of the check: one stored before the checks is corrected on its page.
  return checkRun({ ...back, plannedHarvest: undefined }, today, rest) ? null : back;
}

/** The run that closed `c` by starting, while that run is still on. */
export function closerOf(c: Cycle, others: Cycle[]): Cycle | null {
  if (!closedByNextRun(c) || !c.harvestedOn) return null;
  const day = addDays(c.harvestedOn, 1);
  return others.find((o) => o.id !== c.id && o.roomId === c.roomId && o.status === "active" && o.flipDate === day && o.flipDate !== c.flipDate) ?? null;
}

/** Whether a run holds a day, as entries are filed: flip to harvest, or to today while it is on. A run with no days holds none. */
function holdsDay(c: Cycle, day: string, today: string): boolean {
  return day >= c.flipDate && day <= (c.status === "active" ? today : (c.harvestedOn ?? c.flipDate));
}

/**
 * The run a day of the room belongs to: of the runs that hold it, the one
 * that flipped last. Two runs share a day only when one flips on the day the
 * other was cut, and that day is the new run's.
 */
export function ownerOf(runs: Cycle[], day: string, today: string): Cycle | undefined {
  let best: Cycle | undefined;
  for (const r of runs) if (holdsDay(r, day, today) && (!best || r.flipDate > best.flipDate)) best = r;
  return best;
}

/**
 * The entries a run's dates claim, and the ones they let go. `others` are
 * the room's other runs. Every entry on a day the run holds belongs to it
 * (ownerOf), whichever run it was saved under: a flip recorded a few days
 * late used to leave its first days filed under the run before, with that
 * run's flower days. On the day one run was cut and the next flipped, the
 * entry is the new run's, and correcting the run that was cut does not take
 * it back. An entry filed under this run on a day another run holds goes to
 * that run. One from before the flip that no run holds goes back to no run.
 * One dated after the harvest that no run holds keeps the run's id, which is
 * how the run page reads it (README, 2026-11-28). Every entry carries its
 * flower day from the flip of the run it is filed under. Only the entries
 * that change are returned.
 */
export function refile(entries: Checkin[], run: Cycle, today: string, others: Cycle[] = []): Checkin[] {
  const runs = [run, ...others.filter((o) => o.id !== run.id && o.roomId === run.roomId)];
  const out: Checkin[] = [];
  for (const c of entries) {
    if (c.roomId !== run.roomId) continue;
    const owner = ownerOf(runs, c.day, today);
    // Another run's day, or a day no run holds, is this run's to change only for an entry filed under it.
    if (owner?.id !== run.id && c.cycleId !== run.id) continue;
    const to = owner ?? (c.day < run.flipDate ? undefined : run);
    const cycleId = to?.id;
    const dayOfFlower = to ? (flowerDay(to.flipDate, c.day) ?? undefined) : undefined;
    if (cycleId === c.cycleId && dayOfFlower === c.dayOfFlower) continue;
    const next: Checkin = { ...c, cycleId, dayOfFlower };
    if (cycleId === undefined) delete next.cycleId;
    if (dayOfFlower === undefined) delete next.dayOfFlower;
    out.push(next);
  }
  return out;
}

/**
 * Entries on this run's days that are filed under another run, which refile
 * would bring here. Start the run refiles since 2026-11-28; a run started
 * before that can still have its first days under the run before it.
 */
export function strays(entries: Checkin[], run: Cycle, today: string, others: Cycle[] = []): Checkin[] {
  const was = new Map(entries.map((c) => [c.id, c.cycleId]));
  return refile(entries, run, today, others).filter((c) => c.cycleId === run.id && !!was.get(c.id) && was.get(c.id) !== run.id);
}

export type RunWeek<T> = { week: number; from: number; to: number; rows: T[] };

/** A run's readings by week of flower, newest week first and newest day first inside it. Week 1 is days 1 to 7. */
export function byWeek<T extends { day: number; c: Checkin }>(rs: T[]): RunWeek<T>[] {
  const weeks = new Map<number, T[]>();
  for (const r of rs) {
    const w = Math.max(1, Math.ceil(r.day / 7));
    weeks.set(w, [...(weeks.get(w) ?? []), r]);
  }
  return [...weeks.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([week, rows]) => ({ week, from: (week - 1) * 7 + 1, to: week * 7, rows: rows.sort((x, y) => y.day - x.day || y.c.at - x.c.at) }));
}
