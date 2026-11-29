import type { ActionItem, CalEvent, Room } from "./types";
import { addDays, diffDays, fmtDay, isISODate } from "./dates";
import { inCalendarYears } from "./calendar";
import { roomNamedIn } from "./roomtag";

/**
 * Action items from a call or a report, typed as text lines (README:
 * "Action items are text lines, parsed"), one item a line:
 *
 *   grower: flush Flower 02 by Dec 3
 *   consultant: review the substrate EC trend by 12/4
 *   check emitter delivery rates                 (no owner word: the grower's)
 *
 * "consultant:" (or the older "rgs:") makes it the consultant's; "grower:"
 * or "client:" the grower's. Any case.
 *
 * A date anywhere in the line is the item's due date: 2026-12-03, Dec 3,
 * December 3rd, 3 Dec, 12/3/26, "by 12/3" or "by Friday". A date without a
 * year takes the year that puts it nearest the call, so "Jan 4" on a call of
 * Dec 28 is the coming January. A bare 12/3 counts only after "by", "due",
 * "before", "until", "on" or a weekday, so "switch the lights to 12/12" and
 * "cut 1/2 of the fan leaves" have no date. "May" and "march" are words as
 * well, so "may 3 plants need culling" has none either. A date at the end of
 * the line, with its "by", is taken out of the text, since the screens print
 * the date beside it; one in the middle stays where it was typed.
 *
 * A line that names one live room by its full name (whole words) is filed
 * under that room. Two rooms named leave it facility-wide. A name as short
 * as "A" or "1" counts only after a room word ("Room A", lib/roomtag.ts).
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const WEEKDAY = "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\\b\\.?";
const KEY = "(?:by|due|on|before|until|no later than)";
const ORD = "(?:st|nd|rd|th)?";

type Found = { due: string; index: number; end: number };

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** The year that puts month/day nearest the reference day. */
function nearest(m: number, d: number, ref: string): string | undefined {
  const y = Number(ref.slice(0, 4));
  let best: string | undefined;
  for (const yy of [y - 1, y, y + 1]) {
    const day = iso(yy, m, d);
    if (!isISODate(day)) continue;
    if (!best || Math.abs(diffDays(ref, day)) < Math.abs(diffDays(ref, best))) best = day;
  }
  return best;
}

const fullYear = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

/** Every date phrase in a line, in order. */
function dates(line: string, ref: string): Found[] {
  const out: Found[] = [];
  const at = (re: RegExp, make: (m: RegExpMatchArray) => string | undefined) => {
    for (const m of line.matchAll(re)) {
      const index = m.index ?? 0;
      const due = make(m);
      // A year the calendar cannot show stays in the text: no week would list the item.
      if (due && inCalendarYears(due)) out.push({ due, index, end: index + m[0].length });
    }
  };
  const lead = `(?:^|(?<=[\\s(,;]))(${KEY}\\s+)?(?:${WEEKDAY},?\\s+)?`;
  // "may" and "march" are words as well as months: "may 3 plants need
  // culling" and "march 2 trays to veg" carry no date. Without "by" or the
  // like, a weekday or a year, they make a date only at the end of the line.
  const word = (m: RegExpMatchArray, month: string, year: string | undefined) => {
    if (m[1] || year || !/^(may|march)$/i.test(month.replace(/\.$/, ""))) return false;
    if (/^(?:mon|tue|wed|thu|fri|sat|sun)/i.test(m[0])) return false;
    return line.slice((m.index ?? 0) + m[0].length).replace(/^[\s.]+$/, "") !== "";
  };
  // 2026-12-03
  at(new RegExp(`${lead}(\\d{4})-(\\d{1,2})-(\\d{1,2})\\b`, "gi"), (m) => iso(+m[2], +m[3], +m[4]));
  // Dec 3, December 3rd, Dec. 3, 2026
  at(new RegExp(`${lead}${MONTH}\\s+(\\d{1,2})${ORD}(?:,?\\s+(\\d{4}))?\\b`, "gi"), (m) => {
    if (word(m, m[2], m[4])) return undefined;
    const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    return m[4] ? iso(+m[4], mo, +m[3]) : nearest(mo, +m[3], ref);
  });
  // 3 Dec, 3rd December 2026
  at(new RegExp(`${lead}(\\d{1,2})${ORD}\\s+${MONTH}(?:,?\\s+(\\d{4}))?\\b`, "gi"), (m) => {
    if (word(m, m[3], m[4])) return undefined;
    const mo = MONTHS.indexOf(m[3].slice(0, 3).toLowerCase()) + 1;
    return m[4] ? iso(+m[4], mo, +m[2]) : nearest(mo, +m[2], ref);
  });
  // 12/3/2026 or 12/3/26: a year makes it a date wherever it is.
  at(new RegExp(`${lead}(\\d{1,2})/(\\d{1,2})/(\\d{4}|\\d{2})\\b`, "gi"), (m) => iso(fullYear(m[4]), +m[2], +m[3]));
  // 12/3 with no year. In a grow room "12/12" is a light schedule and "by
  // 1/2" can be a half, so a bare number pair is a date only after "by",
  // "due", "before", "until" or "on", or with a weekday before it ("Wed
  // 12/2"). Even then a small fraction (1/2, 3/4) is not one, and after
  // "on" a pair that adds up to 24 (12/12, 11/13) is the hours of light,
  // unless a weekday or a leading zero (01/06) says it is a date.
  at(new RegExp(`(?:^|(?<=[\\s(,;]))((?:by|due|before|until|on)\\s+)?(${WEEKDAY},?\\s+)?(\\d{1,2})/(\\d{1,2})(?![\\d/])`, "gi"), (m) => {
    const [key, day, mo, d] = [(m[1] ?? "").trim().toLowerCase(), m[2], m[3], m[4]];
    if (!key && !day) return undefined;
    const plainly = !!day || mo.startsWith("0") || d.startsWith("0");
    if (!plainly && +mo < +d && +d <= 8) return undefined;
    if (!plainly && key === "on" && +mo + +d === 24) return undefined;
    return nearest(+mo, +d, ref);
  });
  // "by Friday": the first one after the call.
  at(new RegExp(`(?:^|(?<=[\\s(,;]))(${KEY}\\s+|next\\s+)(${WEEKDAY})(?![\\w,]*\\s+(?:\\d|${MONTH}))`, "gi"), (m) => {
    const want = DAYS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (want < 0) return undefined;
    const dow = new Date(`${ref}T12:00:00Z`).getUTCDay();
    return addDays(ref, ((want - dow + 7) % 7) || 7);
  });
  // A phrase found twice (12/3/26 also looks like 12/3) counts once: keep the longest.
  return out
    .filter((f) => !out.some((o) => o !== f && o.index <= f.index && o.end >= f.end && o.end - o.index > f.end - f.index))
    .sort((a, b) => a.index - b.index);
}

/** The due date a line carries, and the text with a closing date taken out. */
export function findDue(body: string, ref: string): { due?: string; text: string } {
  const all = dates(body, ref);
  const last = all[all.length - 1];
  if (!last) return { text: body };
  const tail = body.slice(last.end).replace(/^[\s.]+$/, "");
  if (tail !== "") return { due: last.due, text: body };
  // At the end: take it out, with the "by" before it and any comma left hanging.
  const text = body.slice(0, last.index).replace(/[\s,;:(-]+$/, "").trim();
  return { due: last.due, text: text || body };
}

/** One typed line as an action item. */
export function parseLine(line: string, ref: string, rooms: Pick<Room, "id" | "name">[] = []): ActionItem | null {
  const l = line.trim();
  if (!l) return null;
  const m = l.match(/^(consultant|rgs|grower|client)\s*:\s*(.*)$/i);
  const owner: ActionItem["owner"] = m && /^(consultant|rgs)$/i.test(m[1]) ? "rgs" : "client";
  const body = (m ? m[2] : l).trim();
  if (!body) return null;
  const { due, text } = findDue(body, ref);
  const room = roomNamedIn(text, rooms);
  return { text, owner, ...(due ? { due } : {}), ...(room ? { roomId: room.id } : {}) };
}

/** Every line of the box, as items. Blank lines are skipped. */
export function parseActions(text: string, ref: string, rooms: Pick<Room, "id" | "name">[] = []): ActionItem[] {
  return text
    .split(/\r?\n/)
    .map((l) => parseLine(l, ref, rooms))
    .filter((a): a is ActionItem => a !== null);
}

/** A due date the way it is typed back into the box: "Dec 3", or "Dec 3, 2027" when the year would not come back by itself. */
export function dueWords(due: string, ref: string): string {
  const short = fmtDay(due);
  return findDue(`x by ${short}`, ref).due === due ? short : fmtDay(due, { month: "short", day: "numeric", year: "numeric" });
}

/** An item as a line of the box, so saving it again changes nothing. */
export function actionLine(a: ActionItem, ref: string): string {
  const who = a.owner === "rgs" ? "consultant" : "grower";
  const inText = a.due !== undefined && findDue(a.text, ref).due === a.due;
  return `${who}: ${a.text}${a.due && !inText ? ` by ${dueWords(a.due, ref)}` : ""}`;
}

/* ------------------------------ the calendar ------------------------------ */

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
// Little words say nothing about the task: "check the fans" and "check the
// pumps" are two tasks, not one reworded for sharing "the".
const STOP = new Set(["the", "an", "and", "or", "of", "on", "in", "at", "to", "for", "by", "with", "from", "into", "is", "it", "its", "be", "as", "per", "then", "this", "that", "all", "any"]);
const words = (s: string) => new Set(norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w)));
function likeness(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

/**
 * Pair each item of the box as saved now with the item it was before, so a
 * calendar item keeps following its line. Same words first; then, for a
 * line that was reworded, the closest earlier line of the same owner that
 * shares at least half its words, among the earlier lines `canTake` allows.
 */
export function pairItems(before: ActionItem[], after: ActionItem[], canTake: (j: number) => boolean = () => true): (number | undefined)[] {
  const used = new Set<number>();
  const pair: (number | undefined)[] = after.map(() => undefined);
  after.forEach((a, i) => {
    const j = before.findIndex((b, k) => !used.has(k) && norm(b.text) === norm(a.text));
    if (j >= 0) {
      pair[i] = j;
      used.add(j);
    }
  });
  const scored: { i: number; j: number; s: number }[] = [];
  after.forEach((a, i) => {
    if (pair[i] !== undefined) return;
    before.forEach((b, j) => {
      if (used.has(j) || b.owner !== a.owner || !canTake(j)) return;
      const s = likeness(a.text, b.text);
      if (s >= 0.5) scored.push({ i, j, s });
    });
  });
  for (const { i, j } of scored.sort((x, y) => y.s - x.s)) {
    if (pair[i] !== undefined || used.has(j)) continue;
    pair[i] = j;
    used.add(j);
  }
  return pair;
}

export type CallSync = {
  /** The items to store on the note, each with the calendar item it put there. */
  actions: ActionItem[];
  create: CalEvent[];
  update: CalEvent[];
  remove: string[];
};

/**
 * What a save of a call note does to the calendar.
 *
 * Nothing reaches the calendar before the client summary is delivered: the
 * grower reads the calendar, and an item from a note they cannot see yet
 * only puzzles them. From delivery on, every save brings the calendar in
 * line with the note: a new dated line adds an item, a date or wording or
 * owner or room changed in the note changes the item, a line taken out (or
 * its date taken off) removes its item.
 *
 * What the calendar did on its own is kept. Only what the NOTE changed is
 * written, so an item the grower moved keeps its new date until the
 * consultant changes that line's date. A ticked item is never removed. An
 * item removed on the calendar is not put back unless its line's date is
 * changed in the note.
 *
 * A reworded line takes over its old line's item only while that item is
 * open. A ticked item is the record of the old task, so it stays as it is,
 * and the new words are a task of their own with a new item. So is a line
 * whose old item was removed on the calendar: otherwise a new task that
 * shares words with the old one would never reach the calendar.
 *
 * `events` holds the facility's call items that can belong to this note:
 * the ones that carry its id, and older ones written before items carried
 * one (source "call", no callId), which are taken over when their title is
 * the line's words and their date or note says they came from this call.
 */
export function planCallSync(input: {
  call: { id: string; facilityId: string; heldOn: string };
  before: ActionItem[];
  after: ActionItem[];
  events: CalEvent[];
  delivered: boolean;
  now: number;
  newId: () => string;
}): CallSync {
  const { call, events, delivered, now, newId } = input;
  const before = input.before.map((b) => ({ ...b }));
  const byId = new Map(events.filter((e) => e.facilityId === call.facilityId).map((e) => [e.id, e]));
  const taken = new Set(before.map((b) => b.eventId).filter(Boolean) as string[]);

  // Items saved before the link existed: find the calendar item the old code wrote.
  for (const b of before) {
    if (b.eventId || !b.due) continue;
    const from = `From the call of ${call.heldOn}.`;
    const legacy = events
      .filter((e) => e.facilityId === call.facilityId && e.source === "call" && !e.callId && !taken.has(e.id) && norm(e.title) === norm(b.text) && (e.date === b.due || e.note === from))
      .sort((x, y) => Number(y.date === b.due) - Number(x.date === b.due))[0];
    if (legacy) {
      b.eventId = legacy.id;
      taken.add(legacy.id);
    }
  }

  // Before delivery nothing is on the calendar, so there is nothing to check.
  const followable = (b: ActionItem) => {
    if (!delivered || !b.eventId) return true;
    const ev = byId.get(b.eventId);
    return !!ev && !ev.doneAt;
  };
  const pair = pairItems(before, input.after, (j) => followable(before[j]));
  const after: ActionItem[] = input.after.map((a, i) => {
    const b = pair[i] === undefined ? undefined : before[pair[i]!];
    const item: ActionItem = { ...a };
    delete item.eventId;
    if (b?.eventId) item.eventId = b.eventId;
    return item;
  });
  const out: CallSync = { actions: after, create: [], update: [], remove: [] };
  if (!delivered) return out;

  after.forEach((a, i) => {
    const b = pair[i] === undefined ? undefined : before[pair[i]!];
    const ev = a.eventId ? byId.get(a.eventId) : undefined;
    if (!a.due) {
      // The date was taken off the line: off the calendar, unless it is ticked.
      if (ev && !ev.doneAt) {
        out.remove.push(ev.id);
        delete a.eventId;
      }
      return;
    }
    if (!ev) {
      // The same line, its item removed on the calendar: it stays removed while the line keeps its date.
      if (a.eventId && b && b.due === a.due) return;
      const e: CalEvent = {
        id: newId(),
        facilityId: call.facilityId,
        ...(a.roomId ? { roomId: a.roomId } : {}),
        callId: call.id,
        date: a.due,
        title: a.text,
        kind: "task",
        owner: a.owner,
        source: "call",
        note: `From the call of ${call.heldOn}.`,
        createdBy: "rgs",
        createdAt: now,
      };
      out.create.push(e);
      a.eventId = e.id;
      return;
    }
    const next: CalEvent = { ...ev, callId: call.id };
    if (!b || b.due !== a.due) next.date = a.due;
    if (!b || norm(b.text) !== norm(a.text)) next.title = a.text;
    if (!b || b.owner !== a.owner) next.owner = a.owner;
    if (!b || (b.roomId ?? "") !== (a.roomId ?? "")) next.roomId = a.roomId;
    if (next.roomId === undefined) delete next.roomId;
    const changed = (["date", "title", "owner", "roomId", "callId"] as const).some((k) => next[k] !== ev[k]);
    if (changed) out.update.push({ ...next, updatedAt: now });
  });

  // Lines taken out of the note: their open items go too. Ticked ones stay as a record.
  const kept = new Set(pair.filter((j): j is number => j !== undefined));
  before.forEach((b, j) => {
    if (kept.has(j) || !b.eventId) return;
    const ev = byId.get(b.eventId);
    if (ev && !ev.doneAt) out.remove.push(ev.id);
  });
  return out;
}
