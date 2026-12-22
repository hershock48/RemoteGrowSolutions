import { addDays } from "./dates";
import type { CalEvent, Checkin } from "./types";

/**
 * Where an entry stands with the consultant. No database and no React here,
 * so all of it is tested (lib/__tests__/entryreview.test.ts).
 *
 * The software already said what a grower had not handed in (lib/rules.ts,
 * "missing"). This is the other half, asked for in the review Jake sent on
 * 2026-12-22: what the consultant has and has not looked at, so he opens the
 * site in the morning and sees where he left off. An entry is one of four
 * things once it exists:
 *
 *   unreviewed  it arrived and he has not marked it, or the grower changed it
 *               after he did
 *   reviewed    he marked it, with or without a note
 *   action      he marked it and assigned the grower something to do, which
 *               is an item on the calendar (source "review") not ticked yet
 *   resolved    that item is ticked done
 *
 * An entry the consultant typed or added to himself needs no review: he has
 * seen it. The action is an ordinary calendar item, so it shows on the room's
 * Tasks tab, on the calendar and in the weekly report like any other, and the
 * grower ticks it there.
 */
export type ReviewStatus = "unreviewed" | "reviewed" | "action" | "resolved";

export const REVIEW_WORD: Record<ReviewStatus, string> = {
  unreviewed: "Unreviewed",
  reviewed: "Reviewed",
  action: "Action assigned",
  resolved: "Resolved",
};

/**
 * How far back the queue reaches. An entry older than this that was never
 * marked is history: the queue is this morning's work, and a facility that
 * joined before 2026-12-22 does not open with every entry it ever made.
 */
export const REVIEW_WINDOW_DAYS = 14;

/** The grower saved the entry again after it was reviewed. */
export const changedSince = (c: Pick<Checkin, "review" | "at" | "submittedBy">): boolean => !!c.review && c.submittedBy !== "rgs" && c.at > c.review.at;

/** `action` is the calendar item `c.review.actionId` names, when it still exists. */
export function reviewStatus(c: Pick<Checkin, "review" | "at" | "submittedBy">, action?: Pick<CalEvent, "doneAt"> | null): ReviewStatus {
  if (!c.review) return c.submittedBy === "rgs" ? "reviewed" : "unreviewed";
  if (changedSince(c)) return "unreviewed";
  // An action taken off the calendar leaves a plain review behind.
  if (c.review.actionId && action) return action.doneAt ? "resolved" : "action";
  return "reviewed";
}

/** The entries waiting for the consultant, oldest first: the order he works through them. */
export function toReview(checkins: Checkin[], today: string): Checkin[] {
  const from = addDays(today, -REVIEW_WINDOW_DAYS);
  return checkins.filter((c) => c.day >= from && reviewStatus(c) === "unreviewed").sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at);
}

/** The actions assigned from a review and not ticked done, oldest due date first. */
export function waitingActions(events: CalEvent[]): CalEvent[] {
  return events.filter((e) => e.source === "review" && !e.doneAt).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

export type ReviewCounts = { unreviewed: number; waiting: number; overdue: number };

export function reviewCounts(checkins: Checkin[], events: CalEvent[], today: string): ReviewCounts {
  const waiting = waitingActions(events);
  return { unreviewed: toReview(checkins, today).length, waiting: waiting.length, overdue: waiting.filter((e) => e.date < today).length };
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "3 entries to review. 2 actions with the grower, 1 past due." or "Every entry is reviewed." */
export function reviewLine(c: ReviewCounts): string {
  const first = c.unreviewed ? `${n(c.unreviewed, "entry", "entries")} to review.` : "Every entry is reviewed.";
  if (!c.waiting) return first;
  return `${first} ${n(c.waiting, "action")} with the grower${c.overdue ? `, ${c.overdue} past due` : ""}.`;
}
