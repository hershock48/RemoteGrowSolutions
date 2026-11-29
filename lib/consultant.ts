import { addDays, daysAgo, fmtDay, fmtDayName, weekStart } from "./dates";
import { isCurrent, type Now } from "./now";
import { SEVERITY_RANK, type Flag, type RoomState, type Summary } from "./rules";
import { LIVE_PLATFORMS } from "./site";
import type { CallNote, Checkin, Report, Room } from "./types";

/**
 * What the consultant home says about each facility, and how a facility made
 * from an inquiry is filled in. No database and no React here, so all of it
 * is tested (lib/__tests__/consultant.test.ts).
 *
 * The home answers "who needs me". Facilities with a room missing its entries
 * come first, then those with a room out of range, worst first, then the rest
 * by name, so a quiet facility keeps its place from one morning to the next.
 * Each card names the rooms behind its counts, in the rules' own sentences,
 * and says when the last call was written up and where last week's report
 * stands.
 */

const byName = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });

/** Most missing rooms first, then most rooms out of range, then by name. */
export function byNeed<T extends { name: string; summary: Summary }>(list: T[]): T[] {
  return [...list].sort((a, b) => b.summary.missing - a.summary.missing || b.summary.flagged - a.summary.flagged || byName(a.name, b.name));
}

/**
 * The card's mark, in the shape and words StatusMark draws. The counts are
 * the status cluster's (lib/rules.ts facilitySummary): running flower rooms
 * with something to judge. The mark is green only when one of them is on
 * target, so a facility with no flower room, none with a run on, or runs with
 * nothing due yet is never drawn as on target.
 */
export function cardTone(summary: Summary, running: boolean, flower = running): { tone: "ok" | "warn" | "miss" | "none"; label: string } {
  if (summary.missing) return { tone: "miss", label: "Entries missing" };
  if (summary.flagged) return { tone: "warn", label: "Needs attention" };
  if (summary.onTarget) return { tone: "ok", label: "On target" };
  if (!flower) return { tone: "none", label: "No flower rooms yet" };
  if (!running) return { tone: "none", label: "No run on" };
  return { tone: "none", label: "Nothing due yet" };
}

export type RoomLine = { roomId: string; roomName: string; tone: "miss" | "warn" | "stale"; code: string; text: string; more: number };

/**
 * One line per flower room that needs the consultant: its worst flag as the
 * rules wrote it, and how many more it has. Missing rooms first, then rooms
 * out of range, then rooms whose readings cannot be judged (`unjudged`, from
 * unjudgedLines), each by name. Only flower rooms and only missing or
 * attention flags, so the lines name exactly the rooms the counts count.
 * Past `max` the rest is a number.
 */
export function roomLines(rooms: Room[], flags: Flag[], max = 3, unjudged: RoomLine[] = []): { lines: RoomLine[]; rest: number } {
  const flower = new Map(rooms.filter((r) => r.kind === "flower" && !r.archivedAt).map((r) => [r.id, r]));
  const byRoom = new Map<string, Flag[]>();
  for (const f of flags) {
    if (f.severity === "info" || !flower.has(f.roomId)) continue;
    byRoom.set(f.roomId, [...(byRoom.get(f.roomId) ?? []), f]);
  }
  const all: RoomLine[] = [...byRoom.entries()].map(([roomId, fs]) => {
    // A stable sort keeps the rules' own order inside a severity.
    const worst = [...fs].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0];
    return { roomId, roomName: flower.get(roomId)!.name, tone: worst.severity === "missing" ? "miss" : "warn", code: worst.code, text: worst.text, more: fs.length - 1 };
  });
  // A room a flag already names keeps that line: the flag says more.
  const named = new Set(all.map((l) => l.roomId));
  for (const l of unjudged) if (flower.has(l.roomId) && !named.has(l.roomId)) all.push(l);
  const rank = { miss: 0, warn: 1, stale: 2 } as const;
  all.sort((a, b) => rank[a.tone] - rank[b.tone] || byName(a.roomName, b.roomName));
  return { lines: all.slice(0, max), rest: Math.max(0, all.length - max) };
}

/** The readings Home draws a mark for, by the mark's name (lib/rules.ts MARK_GROUPS). */
const MARKED = [
  ["tempF", "environment"],
  ["feedEc", "feed"],
  ["runoffEc", "runoff"],
] as const;

const and = (words: string[]) => (words.length < 3 ? words.join(" and ") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

/**
 * A line for each running flower room that no flag names but whose readings
 * cannot be judged, as lib/rules.ts roomState words it: "Old reading" (a
 * reading Home draws a mark for is older than the last day an entry was due)
 * or "Partial data" (one of them has no reading in the week up to the run's
 * latest entry). Such a room counts under Attention, so the card names it.
 * `nowFor` is lib/now.ts nowOf on the room's run entries.
 */
export function unjudgedLines(rooms: Room[], states: Map<string, RoomState>, nowFor: (room: Room) => Now, today: string): RoomLine[] {
  const out: RoomLine[] = [];
  for (const room of rooms) {
    const state = states.get(room.id);
    if (room.kind !== "flower" || room.archivedAt || state?.tone !== "stale") continue;
    const now = nowFor(room);
    // The sheet photo stands for the runoff when it is newer, as roomState counts it.
    const read = (k: (typeof MARKED)[number][0]) => (k === "runoffEc" && now.sheet && !now.runoffEc?.current ? now.sheet : now[k]);
    const old = MARKED.filter(([k]) => read(k) && !read(k)!.current);
    const none = MARKED.filter(([k]) => !read(k));
    let text = `${state.word}.`;
    if (state.word === "Old reading" && old.length) {
      const day = old.map(([k]) => read(k)!.day).sort()[0];
      text = `Old reading. The ${and(old.map(([, w]) => w))} reading${old.length === 1 ? " is" : "s are"} from ${fmtDayName(day, today)}, ${daysAgo(day, today)}.`;
    } else if (none.length && now.day) {
      text = `Partial data. No ${and(none.map(([, w]) => w))} reading in the week up to the latest entry, ${fmtDayName(now.day, today)}.`;
    }
    out.push({ roomId: room.id, roomName: room.name, tone: "stale", code: state.word === "Old reading" ? "old-reading" : "partial-data", text, more: 0 });
  }
  return out;
}

/** "1 flower room", "4 flower rooms". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * "Latest entry Fri Nov 27." The newest by the day it is for, then by when it
 * was saved. Its age is said only once it is older than the last day an entry
 * was due (lib/now.ts isCurrent), the freshness rule Home and the rooms read:
 * "Latest entry Fri Nov 20, 8 days ago."
 */
export function lastEntryLine(entries: Checkin[], today: string): string {
  const last = [...entries].sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at)[0];
  return last ? `Latest entry ${fmtDayName(last.day, today)}${isCurrent(last.day, today) ? "" : `, ${daysAgo(last.day, today)}`}.` : "No entries yet.";
}

/** "Last call Thu Nov 19, 9 days ago." from the newest call note, by the day the call was held. */
export function callLine(calls: CallNote[], today: string): string {
  const last = [...calls].sort((a, b) => b.heldOn.localeCompare(a.heldOn) || b.createdAt - a.createdAt)[0];
  return last ? `Last call ${fmtDayName(last.heldOn, today)}, ${daysAgo(last.heldOn, today)}.` : "No call written up yet.";
}

/** "Nov 16 to 22", "Nov 30 to Dec 6", "Dec 28, 2026 to Jan 3, 2027" around a new year. */
export function weekRange(weekOf: string): string {
  const end = addDays(weekOf, 6);
  if (weekOf.slice(0, 4) !== end.slice(0, 4)) return `${fmtDay(weekOf, { month: "short", day: "numeric", year: "numeric" })} to ${fmtDay(end, { month: "short", day: "numeric", year: "numeric" })}`;
  return weekOf.slice(0, 7) === end.slice(0, 7) ? `${fmtDay(weekOf)} to ${Number(end.slice(8))}` : `${fmtDay(weekOf)} to ${fmtDay(end)}`;
}

export type ReportLine = { text: string; report: Report | null };

/**
 * Where the weekly report stands. The line is about the last full week until
 * its report is approved, so a missing or unfinished one is never hidden by
 * a draft for the week in progress. Once it is approved, a report already
 * started for the week in progress (one drafted on a Friday) takes the line.
 * The week in progress having no report is never mentioned, so the line does
 * not call a week late before it has ended.
 */
export function reportLine(reports: Report[], today: string): ReportLine {
  const lastWeek = weekStart(addDays(today, -7));
  const last = reports.find((x) => x.weekOf === lastWeek) ?? null;
  const next = last?.status === "approved" ? reports.find((x) => x.weekOf === weekStart(today)) : undefined;
  const r = next ?? last;
  if (!r) return { text: `No report for ${weekRange(lastWeek)} yet.`, report: null };
  return { text: `The report for ${weekRange(r.weekOf)} is ${r.status === "approved" ? "approved" : "a draft"}.`, report: r };
}

/**
 * A mailto: link for an inquiry's email, only when the text is one plain
 * address. The public form keeps what the visitor typed, and a "?", "&" or
 * "," in it would set the subject, the body or more recipients of the
 * consultant's reply. Anything else is shown as words.
 */
export function mailHref(email: string | undefined): string | null {
  const s = (email ?? "").trim();
  return /^[A-Za-z0-9._+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(s) ? `mailto:${s}` : null;
}

/**
 * A tel: link for an inquiry's phone, only when the text is a phone number:
 * digits and the usual marks, 7 to 15 digits, an extension allowed (the link
 * dials the main number). "Call after 5pm" is shown as words.
 */
export function telHref(phone: string | undefined): string | null {
  const m = (phone ?? "").trim().match(/^(\+?[\d\s().-]+?)\s*(?:(?:ext\.?|x)\s*\d{1,6})?$/i);
  const digits = m ? m[1].replace(/\D/g, "") : "";
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${m![1].startsWith("+") ? "+" : ""}${digits}`;
}

/* ------------------------- a facility from an inquiry ------------------------- */

/**
 * A count for a number box, from what a visitor typed in a free-text box:
 * the number when the text holds exactly one whole number ("4", "1,200",
 * "about 40"), and "" otherwise ("6 to 8", "4 flower, 2 veg", "1.5k"), so
 * digits are never glued together ("4 flower, 2 veg" was 42 rooms).
 */
export function countFrom(text: string | undefined): string {
  const s = text ?? "";
  const runs = s.match(/\d[\d.,]*\d|\d/g) ?? [];
  if (runs.length !== 1) return "";
  const n = runs[0];
  if (!/^\d+$|^\d{1,3}(,\d{3})+$/.test(n)) return "";
  // "2k" is two thousand, not two.
  if (/^\s*(k|thousand)\b/i.test(s.slice(s.indexOf(n) + n.length))) return "";
  return String(Number(n.replace(/,/g, "")));
}

/** The visitor's words, when the box shows something other than exactly what they typed. */
export function theyWrote(text: string | undefined): string {
  const s = (text ?? "").trim();
  if (!s) return "";
  return countFrom(s) === s.replace(/,/g, "") ? "" : s;
}

/** The sensor platform an inquiry names, as the profile lists them, or "" for none or not known. */
export function platformFrom(text: string | undefined): string {
  const s = (text ?? "").toLowerCase();
  return LIVE_PLATFORMS.find((p) => s.includes(p.toLowerCase())) ?? "";
}

/**
 * The clocks a new facility is most likely on, in plain words. Any zone the
 * clock knows can still be set on the profile; the server checks either way.
 */
export const US_ZONES: { id: string; label: string }[] = [
  { id: "America/Detroit", label: "Eastern, Michigan (America/Detroit)" },
  { id: "America/New_York", label: "Eastern (America/New_York)" },
  { id: "America/Chicago", label: "Central (America/Chicago)" },
  { id: "America/Denver", label: "Mountain (America/Denver)" },
  { id: "America/Phoenix", label: "Arizona, no daylight saving (America/Phoenix)" },
  { id: "America/Los_Angeles", label: "Pacific (America/Los_Angeles)" },
  { id: "America/Anchorage", label: "Alaska (America/Anchorage)" },
  { id: "Pacific/Honolulu", label: "Hawaii (Pacific/Honolulu)" },
];
