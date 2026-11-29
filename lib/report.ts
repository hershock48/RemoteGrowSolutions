import type { ActionItem, CalEvent, CallNote, Checkin, Cycle, ReportText, Room } from "./types";
import type { Flag } from "./rules";
import { addDays, diffDays, fmtDay, fmtDayName, flowerDay, weekStart } from "./dates";
import { namesRoom } from "./roomtag";
import { runDays } from "./series";

/**
 * The weekly report, drafted from the data.
 *
 * Week behind: what each room did against its targets, what got done, what
 * did not. Week ahead: what the calendar holds, what to watch. The consultant
 * reads it, edits it, adds the words only a person can add, and approves it.
 * Nothing goes to a client as a draft.
 *
 * THIS IS RULE-BASED, NOT A MODEL. Kevin's standing rule (September 2026) is
 * that no API key exists and model calls do not run from this code. So every
 * sentence here is assembled from a reading and a target, in the plainest
 * form that says the fact: subject, number, target. A model drafting on top
 * of this is a later layer, and this draft is what it would be given.
 */

export type WeekInput = {
  weekOf: string;
  rooms: Room[];
  cycles: Cycle[];
  /** Every check-in that falls inside the week. */
  checkins: Checkin[];
  /** Every event dated inside the week, done or not. */
  events: CalEvent[];
  /** Events in the seven days after the week. */
  upcoming: CalEvent[];
  /** Current flags, for the exceptions block. */
  flags: Flag[];
  /** Calls held during the week. Their action items join the priority actions. */
  calls?: CallNote[];
};

/**
 * The week "Draft report" offers. From Friday it is the week that is
 * ending, so a report written on the Friday or over the weekend covers the
 * week just worked; Monday to Thursday it is last week.
 */
export function draftWeekFor(today: string): string {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  return dow === 5 || dow === 6 || dow === 0 ? weekStart(today) : weekStart(addDays(today, -7));
}

export type Draft = { behind: string[]; ahead: string[]; actions: ActionItem[]; exceptions: string[] };

const one = (n: number) => (Math.round(n * 10) / 10).toString();
/** EC always carries its decimal: "3.0", never "3" beside a "3.5". */
const ec = (n: number) => n.toFixed(1);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pick = (cs: Checkin[], k: keyof Checkin): number[] =>
  cs.map((c) => c[k]).filter((v): v is number => typeof v === "number");
const judge = (v: number, [lo, hi]: [number, number]) => (v < lo ? "under" : v > hi ? "over" : "inside");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Crop-clock milestones the run writes. They are dates in a room's line, never work done or owed. */
const milestone = (e: CalEvent) => e.kind === "flip" || e.kind === "harvest";

/**
 * The runs a room had on during a week, oldest first: every run flipped by
 * the week's end and not harvested before it began, and any run the week's
 * entries carry. A room that turned over mid-week has two.
 */
export function runsInWeek(roomId: string, cycles: Cycle[], entries: Checkin[], weekOf: string, weekEnd: string): Cycle[] {
  const carried = new Set(entries.filter((c) => c.roomId === roomId).map((c) => c.cycleId));
  return cycles
    .filter((c) => c.roomId === roomId && !(c.harvestedOn && c.harvestedOn < c.flipDate))
    .filter((c) => carried.has(c.id) || (c.flipDate <= weekEnd && (c.status === "active" || !c.harvestedOn || c.harvestedOn >= weekOf)))
    .sort((a, b) => a.flipDate.localeCompare(b.flipDate));
}

/** The one run to chart for a room's week: the one most of the week's entries carry, else the latest that was on. */
export function runForWeek(roomId: string, cycles: Cycle[], entries: Checkin[], weekOf: string, weekEnd: string): Cycle | null {
  const runs = runsInWeek(roomId, cycles, entries, weekOf, weekEnd);
  const carrying = (c: Cycle) => entries.filter((e) => e.roomId === roomId && e.cycleId === c.id).length;
  return [...runs].sort((a, b) => carrying(b) - carrying(a) || b.flipDate.localeCompare(a.flipDate))[0] ?? null;
}

/** The flower days a run covered inside the week: from its flip or the Monday, to its harvest or the Sunday. */
export function daysInWeek(c: Cycle, weekOf: string, weekEnd: string): [number, number] {
  const from = c.flipDate > weekOf ? c.flipDate : weekOf;
  const to = c.harvestedOn && c.harvestedOn < weekEnd ? c.harvestedOn : weekEnd;
  const d0 = Math.max(1, flowerDay(c.flipDate, from) ?? 1);
  return [d0, Math.max(d0, flowerDay(c.flipDate, to) ?? d0)];
}

/** "Flower 01, GMO, day 40 to 46." A flip or a harvest inside the week is said with its date. */
function roomHead(room: Room, runs: Cycle[], weekOf: string, weekEnd: string): string {
  if (!runs.length) return `${room.name}.`;
  const parts = runs.map((c) => {
    const [d0, d1] = daysInWeek(c, weekOf, weekEnd);
    const flipped = c.flipDate >= weekOf ? `flipped ${fmtDayName(c.flipDate)}, ` : "";
    const days = d0 === d1 ? `day ${d0}` : `day ${d0} to ${d1}`;
    const grams = c.outcome?.dryGrams ? `, ${Math.round(c.outcome.dryGrams).toLocaleString("en-US")} g dry` : "";
    const harvested = c.harvestedOn && c.harvestedOn >= weekOf && c.harvestedOn <= weekEnd ? `, harvested ${fmtDayName(c.harvestedOn)}${grams}` : "";
    return `${c.genetic || "the run"}, ${flipped}${days}${harvested}`;
  });
  return `${room.name}, ${parts.join("; ")}.`;
}

export function draftReport(input: WeekInput): Draft {
  const { weekOf, rooms, cycles, checkins, events, upcoming, flags, calls = [] } = input;
  const weekEnd = addDays(weekOf, 6);
  const behind: string[] = [];
  const ahead: string[] = [];
  const actions: ActionItem[] = [];
  const exceptions: string[] = [];

  for (const room of rooms.filter((r) => !r.archivedAt)) {
    const cs = checkins.filter((c) => c.roomId === room.id).sort((a, b) => a.at - b.at);
    const t = room.targets;
    const runs = room.kind === "flower" ? runsInWeek(room.id, cycles, cs, weekOf, weekEnd) : [];
    // A room with no run that week and nothing entered has nothing to report.
    if (cs.length === 0 && runs.length === 0) continue;
    const head = roomHead(room, runs, weekOf, weekEnd);
    // A run of the week that is still on owes an entry every weekday.
    const running = runs.find((c) => c.status === "active");
    const planned = running?.plannedHarvest ?? (running ? addDays(running.flipDate, room.flowerDays - 1) : undefined);
    const plan = running && running.status === "active" && planned && planned >= weekOf && planned <= weekEnd ? ` Planned harvest ${fmtDayName(planned)}.` : "";

    if (cs.length === 0) {
      behind.push(`${head} No entries this week.${plan}`);
      if (running) actions.push({ text: `${room.name}: enter data every weekday.`, owner: "client" });
      continue;
    }

    const parts: string[] = [`${cs.length} ${cs.length === 1 ? "entry" : "entries"}.`];

    const rp = avg(pick(cs, "runoffPct"));
    if (rp !== null) parts.push(`Runoff averaged ${one(rp)}%, ${judge(rp, t.runoffPct)} the ${t.runoffPct[0]} to ${t.runoffPct[1]}% target.`);
    const rec = avg(pick(cs, "runoffEc"));
    if (rec !== null) {
      const fe = avg(pick(cs, "feedEc"));
      const vs = fe !== null ? ` against a ${ec(fe)} feed` : "";
      const ceiling = t.runoffEcMax !== undefined ? (rec > t.runoffEcMax ? `, above the ${ec(t.runoffEcMax)} ceiling` : `, under the ${ec(t.runoffEcMax)} ceiling`) : "";
      parts.push(`Runoff EC averaged ${ec(rec)}${vs}${ceiling}.`);
    }
    const temp = avg(pick(cs, "tempF"));
    if (temp !== null) parts.push(`Temperature averaged ${one(temp)}°F, ${judge(temp, t.tempF)} the ${t.tempF[0]} to ${t.tempF[1]}°F target.`);
    const rh = avg(pick(cs, "rh"));
    if (rh !== null) parts.push(`RH averaged ${one(rh)}%, ${judge(rh, t.rh)} the ${t.rh[0]} to ${t.rh[1]}% target.`);
    // A note typed on several lines stays one note, with its line breaks
    // (the editor keeps them: itemsText and reportLines below). The same
    // words on two days are said once.
    const notes = [...new Set(cs.map((c) => c.observations.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n")).filter(Boolean))];
    if (notes.length) parts.push(`Grower noted: ${notes.map((n) => `"${n}"`).join(" ")}`);

    behind.push(`${head}${plan} ${parts.join(" ")}`);
  }

  // Work dated this week. Flips and harvests are in the rooms' lines above.
  const done = events.filter((e) => e.doneAt && !milestone(e));
  const notDone = events.filter((e) => !e.doneAt && !milestone(e) && diffDays(e.date, weekEnd) >= 0);
  if (done.length) behind.push(`Completed: ${done.map((e) => `${e.title}${roomTag(e, rooms)}`).join("; ")}.`);
  if (notDone.length) {
    behind.push(`Still open from the week: ${notDone.map((e) => `${e.title}${roomTag(e, rooms)}, due ${fmtDayName(e.date)}`).join("; ")}.`);
    for (const e of notDone) actions.push({ text: `${e.title}${roomTag(e, rooms)}`, owner: e.owner, due: e.date });
  }

  // The week's calls: their action items, unless the calendar already
  // carries them above or has them ticked done.
  const dated = [...events, ...upcoming];
  for (const a of calls.flatMap((c) => c.actions)) {
    const ev = dated.find((e) => (a.eventId ? e.id === a.eventId : norm(e.title) === norm(a.text) && (!a.due || e.date === a.due)));
    if (ev?.doneAt) continue;
    if (ev && notDone.includes(ev)) continue;
    if (actions.some((x) => norm(x.text) === norm(a.text))) continue;
    // The calendar's date wins: the grower may have moved the item there.
    const due = ev?.date ?? a.due;
    actions.push({ text: a.text, owner: a.owner, ...(due ? { due } : {}) });
  }

  // Week ahead: the calendar, then the crop clock.
  for (const e of upcoming.filter((x) => !milestone(x)).sort((a, b) => a.date.localeCompare(b.date))) {
    const room = roomOf(e, rooms);
    ahead.push(`${fmtDayName(e.date)}: ${e.title} (${room ? `${room}, ` : ""}${e.owner === "rgs" ? "consultant" : "grower"}).`);
  }
  for (const room of rooms.filter((r) => r.kind === "flower" && !r.archivedAt)) {
    const cycle = cycles.find((c) => c.roomId === room.id && c.status === "active");
    if (!cycle) continue;
    const harvestOn = cycle.plannedHarvest ?? addDays(cycle.flipDate, room.flowerDays - 1);
    const until = diffDays(weekEnd, harvestOn);
    // A planned harvest inside the week is in the room's line instead.
    if (until >= 1 && until <= 14) ahead.push(`${room.name}'s planned harvest is ${fmtDayName(harvestOn)}.`);
    const d = flowerDay(cycle.flipDate, addDays(weekEnd, 1));
    if (d !== null) ahead.push(`${room.name} opens next week on day ${d} of ${runDays(room, cycle)}.`);
  }

  for (const f of flags.filter((x) => x.severity !== "info")) exceptions.push(`${f.roomName}: ${f.text}`);

  return { behind, ahead, actions, exceptions };
}

/** An item's room, unless its title already names the room as a whole word. */
function roomOf(e: CalEvent, rooms: Room[]): string {
  const r = e.roomId ? rooms.find((x) => x.id === e.roomId) : undefined;
  return r && !namesRoom(e.title, r.name) ? r.name : "";
}

/** " (Flower 01)" after an item, by the same rule. */
function roomTag(e: CalEvent, rooms: Room[]): string {
  const name = roomOf(e, rooms);
  return name ? ` (${name})` : "";
}

/* ------------------------------ the editor's boxes ------------------------------ */

/**
 * A report section is a list of items, edited as one box with an item a
 * line. An item can hold line breaks of its own (a grower's note typed on
 * two lines): in the box they are drawn as lines indented two spaces under
 * the item, and a line indented two spaces (or a tab) further than the one
 * that started its item continues that item. One stray space does not. Text
 * pasted with the same indent on every line stays one item a line.
 */
export function itemsText(items: string[]): string {
  return items.map((x) => x.replace(/\r\n?/g, "\n").replace(/\n/g, "\n  ")).join("\n");
}

/** How far in a line starts, a tab counting as two spaces. */
const indentOf = (raw: string) => [...raw.slice(0, raw.length - raw.trimStart().length)].reduce((n, c) => n + (c === "\t" ? 2 : 1), 0);

/** The box back into items. Bullets typed at the start of an item are dropped. */
export function reportLines(box: string): string[] {
  const out: string[] = [];
  let indent = -1;
  for (const raw of box.split(/\r?\n/)) {
    const text = raw.trim();
    if (!text) {
      indent = -1;
      continue;
    }
    const lead = indentOf(raw);
    if (indent >= 0 && lead >= indent + 2 && out.length) {
      out[out.length - 1] += `\n${text}`;
      continue;
    }
    indent = lead;
    out.push(text.replace(/^[-•*]\s*/, ""));
  }
  return out.filter(Boolean);
}

/** Whether two versions of a report say the same thing. */
export function sameWords(a: ReportText, b: ReportText): boolean {
  const key = (t: ReportText) => JSON.stringify([t.behind, t.ahead, t.exceptions, t.note.trim(), t.actions.map((x) => [x.text, x.owner, x.due ?? ""])]);
  return key(a) === key(b);
}

/** "Nov 16 to 22", "Nov 30 to Dec 6", with the year only when it is not this year's. */
export function weekWords(weekOf: string, today?: string): string {
  const end = addDays(weekOf, 6);
  const year = (d: string) => (today && today.slice(0, 4) !== d.slice(0, 4) ? `, ${d.slice(0, 4)}` : "");
  if (weekOf.slice(0, 7) === end.slice(0, 7)) return `${fmtDay(weekOf)} to ${end.slice(8, 10).replace(/^0/, "")}${year(end)}`;
  if (weekOf.slice(0, 4) === end.slice(0, 4)) return `${fmtDay(weekOf)} to ${fmtDay(end)}${year(end)}`;
  return `${fmtDay(weekOf)}${year(weekOf)} to ${fmtDay(end)}${year(end)}`;
}
