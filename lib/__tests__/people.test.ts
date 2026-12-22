import { test } from "node:test";
import assert from "node:assert/strict";
import { activity, actor, badge, canSetup, leavesNoLead, nameOf, nameProblem, roleOf, sharedOn, type Who } from "../people";
import type { Person } from "../types";

/**
 * People at a facility, their roles and the history (lib/people.ts), from the
 * review Jake sent on 2026-12-22.
 */

const person = (over: Partial<Person> = {}): Person => ({ id: "p1", name: "Dana Reyes", role: "lead", passcodeSalt: "s", passcodeHash: "h", addedAt: 1, ...over });
const lead = person();
const crew = person({ id: "p2", name: "Sam Ortiz", role: "crew" });
const shared: Who = { viewer: "client" };
const rgs: Who = { viewer: "rgs" };

test("people: a facility with nobody listed works as it always did", () => {
  const f = {};
  assert.equal(roleOf(shared, f), "lead");
  assert.equal(canSetup(shared, f), true);
  assert.equal(badge(shared, f), "Grower");
  assert.equal(nameOf(shared), "the grower");
  assert.equal(sharedOn(f), true);
});

test("people: once there is a lead the shared passcode does the daily work only", () => {
  const f = { people: [lead, crew] };
  assert.equal(roleOf(shared, f), "crew");
  assert.equal(canSetup(shared, f), false);
  assert.equal(badge(shared, f), "Shared passcode");
  // With only crew listed nobody could add a lead, so the shared passcode still can.
  assert.equal(roleOf(shared, { people: [crew] }), "lead");
});

test("people: a lead and the consultant change the setup, crew does not", () => {
  const f = { people: [lead, crew] };
  assert.equal(canSetup({ viewer: "client", person: lead }, f), true);
  assert.equal(canSetup({ viewer: "client", person: crew }, f), false);
  assert.equal(canSetup(rgs, f), true);
  assert.equal(badge({ viewer: "client", person: crew }, f), "Sam Ortiz · crew");
  assert.equal(nameOf({ viewer: "client", person: crew }), "Sam Ortiz");
  assert.equal(nameOf(rgs), "the consultant");
});

test("people: the shared passcode cannot be off without a lead", () => {
  assert.equal(sharedOn({ people: [lead], sharedOff: true }), false);
  assert.equal(sharedOn({ people: [crew], sharedOff: true }), true);
  assert.equal(sharedOn({ sharedOff: true }), true);
});

test("people: the last lead cannot go while the shared passcode is off", () => {
  const f = { people: [lead, crew], sharedOff: true };
  assert.equal(leavesNoLead(f, "p1"), true);
  assert.equal(leavesNoLead(f, "p1", "crew"), true);
  assert.equal(leavesNoLead(f, "p2"), false);
  assert.equal(leavesNoLead({ people: [lead, crew] }, "p1"), false);
  assert.equal(leavesNoLead({ people: [lead, person({ id: "p3", name: "Kai" })], sharedOff: true }, "p1"), false);
});

test("people: a name is needed and is one person's", () => {
  const f = { people: [lead] };
  assert.equal(nameProblem(f, "  "), "name");
  assert.equal(nameProblem(f, "dana  reyes"), "taken");
  assert.equal(nameProblem(f, "Dana Reyes", "p1"), null);
  assert.equal(nameProblem(f, "Sam Ortiz"), null);
});

test("people: a history line carries who did it", () => {
  const a = activity("f1", { viewer: "client", person: crew }, "entered Flower 02 for Dec 22", "/f/x/rooms/r", 5000, "act_1");
  assert.deepEqual(a, { id: "act_1", facilityId: "f1", at: 5000, by: "client", personId: "p2", name: "Sam Ortiz", text: "entered Flower 02 for Dec 22", href: "/f/x/rooms/r" });
  assert.equal(actor(a), "Sam Ortiz");
  assert.equal(actor(activity("f1", shared, "x")), "The grower (shared passcode)");
  assert.equal(actor(activity("f1", rgs, "x")), "The consultant");
});
