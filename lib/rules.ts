import type { CalEvent, Checkin, Cycle, Room, Targets } from "./types";
import type { Tone } from "./status";
import { addDays, diffDays, flowerDay, fmtDay, fmtDayName, weekdayShort } from "./dates";
import { inWindow, isCurrent, isWeekday, READING_WINDOW_DAYS, runEntries, runStart, type Now } from "./now";
import { vpdKpa } from "./vpd";

/**
 * The exceptions engine. The consultant should open the dashboard to a short
 * list of rooms that need a look, not to every reading from every room. This
 * file decides what makes the list.
 *
 * Every comparison is against the ROOM'S OWN targets, set at onboarding and
 * changed on the weekly call. There is no universal threshold anywhere in
 * here, because a runoff number that is right for coco at day 20 is wrong for
 * rockwool at day 50, and a rule that flags both teaches the consultant to
 * ignore the list.
 *
 * Severity is three words the dashboard can colour:
 *   missing    a scheduled submission did not arrive
 *   attention  a reading or a task is outside what the room agreed to
 *   info       a milestone is coming; nothing is wrong
 */

export type Severity = "missing" | "attention" | "info";

export type Flag = {
  roomId: string;
  roomName: string;
  severity: Severity;
  code: string;
  text: string;
  /** The reading's day, when the flag comes from one. For a missed entry, the first day missed. */
  day?: string;
  /** For a missed entry, every weekday it is about, oldest first. */
  days?: string[];
};

/**
 * WHEN A DAY IS MISSED. Data is due daily (Jake, 2026-11-16: "The client must
 * provide data daily"). Until then the rule was three check-ins a week and a
 * room went quiet for more than three days before anything was said.
 *
 * His laminated sheet runs Monday to Friday, so a day is missed when it was a
 * weekday, it is over, and it has no entry. Saturday and Sunday never count
 * against a room, and today never does, because today is not over.
 * Settled 2026-11-27: Kevin's call, to go with weekdays as the sheet has it;
 * Jake will say if he wants the weekend counted. An entry made on a Saturday
 * or Sunday is still taken and still drawn. If the weekend is ever owed,
 * drop the weekday test below.
 */
export function weekdaysMissed(lastDay: string, today: string): string[] {
  const out: string[] = [];
  // Sixty days is past any run's tolerance, and it bounds the loop on a bad date.
  for (let d = addDays(lastDay, 1), i = 0; d < today && i < 60; d = addDays(d, 1), i++) {
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(d);
  }
  return out;
}
/** Every weekday from `from` up to the day before `to`: the days a run owed an entry by then. */
export function weekdaysOwed(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d < to && i < 60; d = addDays(d, 1), i++) if (isWeekday(d)) out.push(d);
  return out;
}
/**
 * How far back a weekday missed BEFORE the newest entry still counts. Six
 * days, so every weekday name in the sentence means one day and never today.
 * The silence after the newest entry always counts in full.
 */
export const MISSED_LOOKBACK_DAYS = 6;
/** How far ahead a milestone shows on the list. */
export const LOOKAHEAD_DAYS = 7;
/** A change in runoff percentage this large against the prior average is worth a sentence. */
export const DRIFT_POINTS = 5;
/** How far back from the newest entry a reading still counts as the room's current one. Kept in lib/now.ts, which every screen reads. */
export { READING_WINDOW_DAYS };

export type RoomInput = {
  room: Room;
  cycle: Cycle | null;
  /** Newest first. */
  checkins: Checkin[];
  events: CalEvent[];
  today: string;
  /** The facility's zone, for the day a run was added. UTC when not given. */
  timeZone?: string;
};

const inRange = (v: number | undefined, r?: [number, number]) =>
  v === undefined || !r ? true : v >= r[0] && v <= r[1];

const one = (n: number) => (Math.round(n * 10) / 10).toString();

/** "Monday", "Monday and Wednesday", "Monday, Tuesday and Wednesday". */
const dayNames = (days: string[]) => {
  const names = days.map((d) => fmtDay(d, { weekday: "long" }));
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};

export function evaluateRoom({ room, cycle, checkins, events, today, timeZone }: RoomInput): Flag[] {
  const flags: Flag[] = [];
  const base = { roomId: room.id, roomName: room.name };
  const active = cycle && cycle.status === "active" ? cycle : null;
  // Only the current run speaks for a flower room (lib/now.ts).
  const entries = runEntries(room, active, checkins);
  const latest = entries[0];

  // Submission compliance, only for rooms with a run on. Every weekday since
  // the run started counts on its own: a later entry used to erase every day
  // missed before it, and a run was charged with the weekdays before its flip.
  if (active && room.kind === "flower") {
    const start = runStart(room, active, timeZone);
    const short = (d: string) => fmtDay(d, { weekday: "short", month: "short", day: "numeric" });
    if (!latest) {
      // A run started this morning, or on a weekend, owes nothing yet.
      const owed = weekdaysOwed(start, today);
      if (owed.length) flags.push({ ...base, severity: "missing", code: "no-checkin", text: `No entry yet in this run. The first was due ${short(owed[0])}.`, day: owed[0], days: owed });
    } else {
      // The silence since the newest entry, in full.
      const gap = weekdaysMissed(latest.day < start ? addDays(start, -1) : latest.day, today);
      // And the weekdays of the last week that a later entry passed over.
      const entered = new Set(entries.map((c) => c.day));
      const from = addDays(today, -MISSED_LOOKBACK_DAYS);
      const holes = weekdaysOwed(start > from ? start : from, latest.day).filter((d) => !entered.has(d));
      if (holes.length) flags.push({ ...base, severity: "missing", code: "missed-day", text: `No entry on ${dayNames(holes)}.`, day: holes[0], days: holes });
      if (gap.length) {
        flags.push({
          ...base,
          severity: "missing",
          code: "stale",
          text: gap.length === 1 ? `No entry on ${fmtDay(gap[0], { weekday: "long" })}.` : `No entry for ${gap.length} weekdays. The last one was ${short(latest.day)}.`,
          day: gap[0],
          days: gap,
        });
      }
    }
  }

  if (latest) {
    const t = room.targets;
    // READING BY READING. An entry for a day is filled in over the day and is
    // often partial: temperature in the morning, runoff after the last shot. So
    // each rule looks at the newest entry that CARRIES its reading, inside a
    // week of the newest entry. Judging the newest entry alone meant that
    // saving Saturday's temperature made Friday's runoff EC flag disappear
    // (found in review, 2026-11-16), while the gauges still showed it amber.
    const pool = inWindow(entries);
    const pick = (k: "runoffPct" | "runoffEc" | "tempF" | "rh" | "co2" | "ppfd" | "feedEc") => {
      const hit = pool.find((c) => typeof c[k] === "number");
      return hit ? { v: hit[k] as number, day: hit.day } : undefined;
    };
    // A reading inside the week but older than the last day an entry was due
    // still raises its flag, and the flag names its day, so it never reads as
    // today's. A day, not an age: a flag's words are kept in the week's
    // report, where "3 days ago" would soon be wrong.
    const flag = (code: string, text: string, day: string) =>
      flags.push({ ...base, severity: "attention", code, text: isCurrent(day, today) ? text : `${text.replace(/\.$/, "")}, from ${fmtDayName(day, today)}.`, day });

    const pct = pick("runoffPct");
    if (pct && !inRange(pct.v, t.runoffPct)) flag("runoff-pct", `Runoff ${one(pct.v)}% against a ${t.runoffPct[0]} to ${t.runoffPct[1]}% target.`, pct.day);
    const rec = pick("runoffEc");
    if (rec && t.runoffEcMax !== undefined && rec.v > t.runoffEcMax) flag("runoff-ec", `Runoff EC ${one(rec.v)} above the room's ${one(t.runoffEcMax)} ceiling.`, rec.day);
    const temp = pick("tempF");
    if (temp && !inRange(temp.v, t.tempF)) flag("temp", `Temperature ${temp.v}°F against ${t.tempF[0]} to ${t.tempF[1]}.`, temp.day);
    const rh = pick("rh");
    if (rh && !inRange(rh.v, t.rh)) flag("rh", `RH ${rh.v}% against ${t.rh[0]} to ${t.rh[1]}.`, rh.day);
    // VPD from the temperature and RH of one and the same entry, never a mix of two days.
    const both = pool.find((c) => c.tempF !== undefined && c.rh !== undefined);
    const vpd = both ? vpdKpa(both.tempF, both.rh) : undefined;
    if (t.vpd && both && vpd !== undefined && !inRange(vpd, t.vpd)) flag("vpd", `VPD ${vpd} kPa against ${t.vpd[0]} to ${t.vpd[1]}.`, both.day);
    const co2 = pick("co2");
    if (t.co2 && co2 && !inRange(co2.v, t.co2)) flag("co2", `CO₂ ${co2.v} ppm against ${t.co2[0]} to ${t.co2[1]}.`, co2.day);
    const ppfd = pick("ppfd");
    if (t.ppfd && ppfd && !inRange(ppfd.v, t.ppfd)) flag("ppfd", `PPFD ${ppfd.v} against ${t.ppfd[0]} to ${t.ppfd[1]}.`, ppfd.day);
    const fec = pick("feedEc");
    if (t.feedEc && fec && !inRange(fec.v, t.feedEc)) flag("feed-ec", `Feed EC ${one(fec.v)} against ${one(t.feedEc[0])} to ${one(t.feedEc[1])}.`, fec.day);

    // Drift: the newest runoff percentage against the mean of the three before it, in this run.
    const withPct = entries.filter((c) => c.runoffPct !== undefined);
    const prior = withPct.slice(1, 4).map((c) => c.runoffPct as number);
    if (pct && prior.length >= 2) {
      const mean = prior.reduce((x, y) => x + y, 0) / prior.length;
      const delta = pct.v - mean;
      if (Math.abs(delta) >= DRIFT_POINTS && inRange(pct.v, t.runoffPct)) {
        flags.push({
          ...base,
          severity: "info",
          code: "runoff-drift",
          text: `Runoff moved ${delta > 0 ? "up" : "down"} ${one(Math.abs(delta))} points against the prior average of ${one(mean)}%.`,
          day: pct.day,
        });
      }
    }
  }

  // Crop calendar: a harvest inside the lookahead window.
  if (active && cycle) {
    const harvestOn = cycle.plannedHarvest ?? addDays(cycle.flipDate, room.flowerDays - 1);
    const until = diffDays(today, harvestOn);
    if (until >= 0 && until <= LOOKAHEAD_DAYS) {
      flags.push({
        ...base,
        severity: "info",
        code: "harvest-soon",
        text: until === 0 ? "Planned harvest is today." : `Planned harvest in ${until} day${until === 1 ? "" : "s"}.`,
        day: harvestOn,
      });
    }
  }

  // A planned harvest that has passed with the run still open is its own note,
  // not an overdue task: the date was a plan, and the fix is to close the run
  // or move the date.
  if (active && cycle) {
    const harvestOn = cycle.plannedHarvest ?? addDays(cycle.flipDate, room.flowerDays - 1);
    const past = diffDays(harvestOn, today);
    if (past > 0) {
      flags.push({
        ...base,
        severity: "info",
        code: "harvest-passed",
        text: `Planned harvest was ${past} day${past === 1 ? "" : "s"} ago and the run is still open. Close it or move the date.`,
        day: harvestOn,
      });
    }
  }

  // Overdue tasks on this room. Flips and harvests are milestones the crop
  // clock writes, not work somebody forgot, so they never count here. Nor do
  // the consultant's own items: his late review flagged the grower's room.
  // They stay on the room's Scheduled list and the calendar's Past due.
  const overdue = events
    .filter((e) => e.roomId === room.id && e.owner !== "rgs" && !e.doneAt && e.kind !== "flip" && e.kind !== "harvest" && diffDays(e.date, today) > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (overdue.length) {
    const oldest = overdue[0];
    const ago = diffDays(oldest.date, today);
    flags.push({
      ...base,
      severity: "attention",
      code: "overdue",
      text:
        overdue.length === 1
          ? `"${oldest.title}" was due ${ago} day${ago === 1 ? "" : "s"} ago.`
          : `${overdue.length} tasks are past due, the oldest "${oldest.title}" by ${ago} day${ago === 1 ? "" : "s"}.`,
      day: oldest.date,
    });
  }

  return flags;
}

export type Summary = { rooms: number; onTarget: number; flagged: number; missing: number };

/** `old`: rooms whose readings are not current (roomState "stale"). They need a look too, so they are never on target. */
export function summarize(roomIds: string[], flags: Flag[], old: string[] = []): Summary {
  const byRoom = new Map<string, Flag[]>();
  for (const f of flags) byRoom.set(f.roomId, [...(byRoom.get(f.roomId) ?? []), f]);
  let flagged = 0;
  let missing = 0;
  for (const id of roomIds) {
    const fs = byRoom.get(id) ?? [];
    if (fs.some((f) => f.severity === "missing")) missing += 1;
    else if (fs.some((f) => f.severity === "attention") || old.includes(id)) flagged += 1;
  }
  return { rooms: roomIds.length, onTarget: roomIds.length - flagged - missing, flagged, missing };
}

/** A room's status in a word or two, with the tone its mark is drawn in. */
export type RoomState = { tone: Tone; word: string };

/**
 * One status per room, read the same way by Home's card, the Rooms table and
 * the room page, from the room's flags and its readings (`now` from nowOf on
 * the room's run entries). A flower room with no run is "No run", never in
 * range; a run with nothing due yet is not missing; a reading too old to
 * count, or none at all this week, keeps a room from reading "In range".
 */
export function roomState(room: Room, cycle: Cycle | null | undefined, flags: Flag[], now: Now): RoomState {
  const mine = flags.filter((f) => f.roomId === room.id && f.severity !== "info");
  if (room.kind === "flower" && !(cycle && cycle.status === "active")) return { tone: "none", word: "No run" };
  const missed = [...new Set(mine.filter((f) => f.severity === "missing").flatMap((f) => f.days ?? []))];
  if (missed.length) return { tone: "miss", word: missed.length === 1 ? `No entry ${weekdayShort(missed[0])}` : `${missed.length} weekdays missed` };
  if (mine.some((f) => f.code !== "overdue")) return { tone: "warn", word: "Out of range" };
  if (mine.length) return { tone: "warn", word: "Task overdue" };
  // The readings Home draws a mark for: environment, feed and runoff.
  const key: ({ current: boolean } | undefined)[] = [now.tempF, now.feedEc, now.runoffEc];
  // Veg, mother and clone rooms report when there is a reading to report.
  if (room.kind !== "flower") return key.some((r) => r?.current) ? { tone: "ok", word: "In range" } : { tone: "none", word: "Advisory" };
  // A flower room's runoff handed in as the sheet photo is handed in, though
  // it has no number to judge. Without this such a room read "Partial data",
  // and counted in Attention, every day.
  if (now.sheet && !now.runoffEc?.current) key[2] = now.sheet;
  if (now.day === undefined) return { tone: "none", word: "Nothing due yet" };
  if (key.some((r) => r && !r.current)) return { tone: "stale", word: "Old reading" };
  if (key.some((r) => !r)) return { tone: "stale", word: "Partial data" };
  return { tone: "ok", word: "In range" };
}

/** Home's three reading marks: the reading each is drawn from, and the flags that speak for its group. */
export const MARK_GROUPS = [
  { name: "Environment", key: "tempF", codes: ["temp", "rh", "vpd", "co2", "ppfd"] },
  { name: "Feed", key: "feedEc", codes: ["feed-ec"] },
  { name: "Runoff", key: "runoffEc", codes: ["runoff-pct", "runoff-ec"] },
] as const;

/** One mark on a room's card. `day` is the day behind a mark drawn as old; `sheet` says the runoff came in as the sheet photo. */
export type Mark = { name: string; tone: Tone; day?: string; sheet?: boolean };

/**
 * Home's reading marks for a flower room, kept here beside roomState so the
 * two cannot part. A mark is judged by every flag of its group and drawn from
 * its group's main reading:
 *   warn   a flag in the group stands, from whatever day its reading is. The
 *          flag line under the mark names the day. Judging only flags from a
 *          current day drew a green Environment over "CO₂ 1500 ppm against
 *          1000 to 1300, from Thu Nov 26." (review, 2026-11-28).
 *   ok     the reading is current and nothing in the group is flagged.
 *   none   the runoff came in as the sheet photo, with no number to judge;
 *          or, with no reading at all, a run with nothing due yet.
 *   stale  the reading is older than the last day an entry was due.
 *   miss   no reading this week, once the run has entries or has missed a day.
 */
export function readingMarks(room: Room, cycle: Cycle | null | undefined, flags: Flag[], now: Now): Mark[] {
  const mine = flags.filter((f) => f.roomId === room.id);
  const running = !!cycle && cycle.status === "active";
  const empty: Tone = running && (now.day !== undefined || mine.some((f) => f.severity === "missing")) ? "miss" : "none";
  return MARK_GROUPS.map(({ name, key, codes }): Mark => {
    if (mine.some((f) => (codes as readonly string[]).includes(f.code))) return { name, tone: "warn" };
    const r = now[key];
    if (r?.current) return { name, tone: "ok" };
    if (key === "runoffEc" && now.sheet) return now.sheet.current ? { name, tone: "none", sheet: true } : { name, tone: "stale", day: now.sheet.day, sheet: true };
    if (r) return { name, tone: "stale", day: r.day };
    return { name, tone: empty };
  });
}

/**
 * The consultant home's counts for one facility, over its flower rooms with a
 * run on and something to judge. A room between runs is idle, and a run with
 * nothing entered and nothing owed yet is waiting: neither is on target, and
 * neither is behind. A run flipped this morning counted On target beside a
 * grey "Nothing to judge yet" (review, 2026-11-28).
 */
export function facilitySummary(rooms: Room[], running: (roomId: string) => boolean, states: Map<string, RoomState>, flags: Flag[]): { summary: Summary; idle: Room[]; waiting: Room[] } {
  const flower = rooms.filter((r) => r.kind === "flower");
  const on = flower.filter((r) => running(r.id));
  const judged = on.filter((r) => states.get(r.id)?.tone !== "none");
  return {
    summary: summarize(
      judged.map((r) => r.id),
      flags,
      judged.filter((r) => states.get(r.id)?.tone === "stale").map((r) => r.id)
    ),
    idle: flower.filter((r) => !running(r.id)),
    waiting: on.filter((r) => states.get(r.id)?.tone === "none"),
  };
}

/** The day-of-flower a reading belongs to, from the room's active cycle. */
export function dayOf(cycle: Cycle | null, day: string): number | undefined {
  if (!cycle || cycle.status !== "active") return undefined;
  return flowerDay(cycle.flipDate, day) ?? undefined;
}

/** Severity order for sorting a mixed list: missing first, then attention, then info. */
export const SEVERITY_RANK: Record<Severity, number> = { missing: 0, attention: 1, info: 2 };

/**
 * Where one reading stands against a room's targets, by the same rules
 * evaluateRoom flags with: a range is inclusive at both ends, runoff EC is
 * judged against its ceiling only, and VPD is the entry's own temperature
 * and RH worked out (vpdKpa). Undefined: inside, or nothing to judge it by.
 * The entry log marks a value with this, so it and the flags never disagree.
 */
export type Judged = "tempF" | "rh" | "vpd" | "co2" | "ppfd" | "feedEc" | "runoffEc" | "runoffPct";

export function outside(k: Judged, v: number | undefined, t: Targets): "above" | "below" | undefined {
  if (v === undefined || !Number.isFinite(v)) return undefined;
  if (k === "runoffEc") return t.runoffEcMax !== undefined && v > t.runoffEcMax ? "above" : undefined;
  const r = t[k];
  if (!r) return undefined;
  return v < r[0] ? "below" : v > r[1] ? "above" : undefined;
}
