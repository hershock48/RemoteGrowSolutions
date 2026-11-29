/**
 * Calendar-day arithmetic on "YYYY-MM-DD" strings, done in UTC so a day is a
 * day and never slides across midnight with the server's clock. The facility's
 * timezone is applied once, in todayIn(), when deciding what "today" is.
 */

export const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(s: unknown): s is string {
  if (typeof s !== "string" || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function todayIn(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Minutes since midnight on the wall clock of a timezone, right now. */
export function minutesNowIn(timeZone: string, now: Date = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    return (get("hour") % 24) * 60 + get("minute");
  } catch {
    return now.getUTCHours() * 60 + now.getUTCMinutes();
  }
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** b minus a, in whole days. */
export function diffDays(a: string, b: string): number {
  const ms = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  return Math.round(ms / 86_400_000);
}

/** The Monday on or before the given day. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = d.getUTCDay(); // 0 Sunday
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(day, -back);
}

export function weekdayShort(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

export function fmtDay(day: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  if (!isISODate(day)) return day;
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

export function fmtDayLong(day: string): string {
  return fmtDay(day, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

export function fmtWhen(ms: number, timeZone: string): string {
  try {
    return new Date(ms).toLocaleString("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

/* ------------------------- dates and times in words -------------------------
 * One format for each kind of date the app prints, so a date reads the same
 * on every screen and a time is always in a named zone, never the server's
 * (the hosting runs in UTC).
 *
 *   fmtDayName("2026-11-28")                         "Sat Nov 28"
 *   fmtShortDate("2026-11-28")                       "Nov 28"
 *   fmtStamp(ms, facility.timezone)                  "Nov 28, 2:14 PM"
 *   fmtStamp(ms, SITE.timezone, facility.timezone)   "Nov 28, 2:14 PM EST" when the two clocks differ
 *   daysAgo("2026-11-17", today)                     "11 days ago"
 *
 * Days are "YYYY-MM-DD" in the facility's zone (todayIn). Pass `today` and a
 * day in another year carries its year: "Nov 28, 2025". To print the day of
 * a moment, take its day first: fmtShortDate(todayIn(tz, new Date(ms)), today).
 * fmtDay and fmtWhen above stay as they are for the screens that use them.
 */

const yearNote = (day: string, today?: string) => (today && isISODate(today) && today.slice(0, 4) !== day.slice(0, 4) ? `, ${day.slice(0, 4)}` : "");

/** "Sat Nov 28". With `today` in another year: "Fri Nov 28, 2025". */
export function fmtDayName(day: string, today?: string): string {
  if (!isISODate(day)) return day;
  return `${weekdayShort(day)} ${fmtDay(day)}${yearNote(day, today)}`;
}

/** "Nov 28". With `today` in another year: "Nov 28, 2025". */
export function fmtShortDate(day: string, today?: string): string {
  if (!isISODate(day)) return day;
  return `${fmtDay(day)}${yearNote(day, today)}`;
}

// ICU puts a narrow no-break space before AM and PM, and older copies a plain
// one. One fixed no-break space keeps "2:14 PM" together on every server and
// every browser, so a stamp drawn on both never differs.
const tidy = (s: string) => s.replace(/[   ](AM|PM)/g, " $1");

const wallClock = (ms: number, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);

/**
 * A moment on the clock of `timeZone`, with no seconds: "Nov 28, 2:14 PM".
 * A moment in another year than `now` carries its year. With `home` (the
 * facility's own zone), the zone is named whenever the two clocks read
 * differently at that moment, "Nov 28, 2:14 PM EST", so a time is never
 * read as local when it is not.
 */
export function fmtStamp(ms: number, timeZone: string, home?: string, now: number = Date.now()): string {
  let out: string;
  try {
    const year = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(t);
    const opts: Intl.DateTimeFormatOptions = { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
    if (year(ms) !== year(now)) opts.year = "numeric";
    out = new Date(ms).toLocaleString("en-US", opts);
  } catch {
    return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }
  try {
    if (home && home !== timeZone && wallClock(ms, home) !== wallClock(ms, timeZone)) {
      const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(ms).find((p) => p.type === "timeZoneName")?.value;
      if (zone) out += ` ${zone}`;
    }
  } catch {
    /* a home zone the clock does not know only loses the label */
  }
  return tidy(out);
}

/** How long ago a day was, in calendar days: "today", "yesterday", "11 days ago", "tomorrow", "in 3 days". */
export function daysAgo(day: string, today: string): string {
  if (!isISODate(day) || !isISODate(today)) return "";
  const n = diffDays(day, today);
  if (n === 0) return "today";
  if (n === 1) return "yesterday";
  if (n === -1) return "tomorrow";
  return n > 0 ? `${n} days ago` : `in ${-n} days`;
}

/** Flower day for a date: the flip date is day 1. Null before the flip. */
export function flowerDay(flipDate: string, day: string): number | null {
  const n = diffDays(flipDate, day) + 1;
  return n >= 1 ? n : null;
}
