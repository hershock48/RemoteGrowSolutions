import { test } from "node:test";
import assert from "node:assert/strict";
import { changedSince, reviewCounts, reviewLine, reviewStatus, toReview, waitingActions } from "../review";
import type { CalEvent, Checkin } from "../types";

/**
 * The consultant's review of an entry (lib/review.ts), from the review Jake
 * sent on 2026-12-22: Unreviewed, Reviewed, Action assigned, Resolved.
 */

const entry = (over: Partial<Checkin> = {}): Checkin => ({ id: "c1", facilityId: "f", roomId: "r", at: 1000, day: "2026-12-21", observations: "", submittedBy: "client", ...over });
const item = (over: Partial<CalEvent> = {}): CalEvent => ({ id: "e1", facilityId: "f", date: "2026-12-23", title: "Cup test", kind: "task", owner: "client", source: "review", createdBy: "rgs", createdAt: 1, ...over });

test("review: a grower's entry is unreviewed until the consultant marks it", () => {
  assert.equal(reviewStatus(entry()), "unreviewed");
  assert.equal(reviewStatus(entry({ review: { at: 2000 } })), "reviewed");
});

test("review: an entry the consultant typed needs no review", () => {
  assert.equal(reviewStatus(entry({ submittedBy: "rgs" })), "reviewed");
});

test("review: a grower's save after the review puts the entry back in the queue", () => {
  const c = entry({ at: 3000, review: { at: 2000 } });
  assert.equal(changedSince(c), true);
  assert.equal(reviewStatus(c), "unreviewed");
  // The consultant adding to it himself afterwards is not a change to look at.
  assert.equal(reviewStatus(entry({ at: 3000, submittedBy: "rgs", review: { at: 2000 } })), "reviewed");
});

test("review: an assigned action is waiting until it is ticked, then resolved", () => {
  const c = entry({ review: { at: 2000, actionId: "e1" } });
  assert.equal(reviewStatus(c, item()), "action");
  assert.equal(reviewStatus(c, item({ doneAt: 5000 })), "resolved");
  // The item was taken off the calendar: the review stands by itself.
  assert.equal(reviewStatus(c, null), "reviewed");
});

test("review: the queue is the last two weeks, oldest first", () => {
  const list = [
    entry({ id: "old", day: "2026-12-01" }),
    entry({ id: "b", day: "2026-12-22", at: 50 }),
    entry({ id: "a", day: "2026-12-21", at: 90 }),
    entry({ id: "seen", day: "2026-12-22", review: { at: 2000 } }),
    entry({ id: "edge", day: "2026-12-08" }),
  ];
  assert.deepEqual(toReview(list, "2026-12-22").map((c) => c.id), ["edge", "a", "b"]);
});

test("review: only actions from a review that are still open are waiting", () => {
  const events = [item({ id: "late", date: "2026-12-20" }), item({ id: "done", doneAt: 9 }), item({ id: "call", source: "call" }), item({ id: "next", date: "2026-12-24" })];
  assert.deepEqual(waitingActions(events).map((e) => e.id), ["late", "next"]);
  const counts = reviewCounts([entry(), entry({ id: "c2", review: { at: 2000 } })], events, "2026-12-22");
  assert.deepEqual(counts, { unreviewed: 1, waiting: 2, overdue: 1 });
});

test("review: the card's line says what is left, and says so when nothing is", () => {
  assert.equal(reviewLine({ unreviewed: 0, waiting: 0, overdue: 0 }), "Every entry is reviewed.");
  assert.equal(reviewLine({ unreviewed: 1, waiting: 0, overdue: 0 }), "1 entry to review.");
  assert.equal(reviewLine({ unreviewed: 3, waiting: 2, overdue: 1 }), "3 entries to review. 2 actions with the grower, 1 past due.");
  assert.equal(reviewLine({ unreviewed: 0, waiting: 1, overdue: 0 }), "Every entry is reviewed. 1 action with the grower.");
});
