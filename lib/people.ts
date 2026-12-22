import type { Activity, Facility, Person } from "./types";

/**
 * Who is signed in to a facility, and what they may change. No database, no
 * cookies and no React here, so all of it is tested
 * (lib/__tests__/people.test.ts).
 *
 * Until 2026-12-22 a facility had one passcode and everyone on the crew
 * shared it, so the software could say "the grower" and nothing more. The
 * review Jake sent that day asked for individual accounts, permissions and a
 * history of changes. A facility can now list its people. Each has a name, a
 * role and a passcode of their own, and signs in with the facility's name and
 * that passcode. The shared passcode keeps working until a lead turns it off,
 * so a facility that never adds anybody works as it always did.
 *
 *   lead   everything the grower side can do, and adds and removes people
 *   crew   the daily work: entries, tasks, uploads, ticking the calendar
 *
 * The shared passcode acts as a lead while the facility has no lead of its
 * own, which is how the first lead gets added. Once there is one it does the
 * daily work only, so the passcode the whole crew knows cannot change the
 * setup or hand itself more access.
 */
export type Role = "lead" | "crew";

/** The person a session belongs to. `person` is absent on the shared passcode and for the consultant. */
export type Who = { viewer: "rgs" } | { viewer: "client"; person?: Person };

export const MAX_PEOPLE = 12;
/** Longer than the shared passcode's minimum: with several passcodes on one door, each guess has more chances. */
export const PERSON_PASSCODE_MIN = 6;

export const people = (f: Pick<Facility, "people">): Person[] => f.people ?? [];
export const hasLead = (f: Pick<Facility, "people">): boolean => people(f).some((p) => p.role === "lead");
/** The shared passcode opens the facility unless a lead turned it off, and it cannot be off without a lead. */
export const sharedOn = (f: Pick<Facility, "people" | "sharedOff">): boolean => !f.sharedOff || !hasLead(f);

/** What this session may do at this facility. */
export function roleOf(who: Who, f: Pick<Facility, "people">): "consultant" | Role {
  if (who.viewer === "rgs") return "consultant";
  if (who.person) return who.person.role;
  return hasLead(f) ? "crew" : "lead";
}

/** Rooms, runs, targets, the profile, the task lists and the people: the setup. */
export const canSetup = (who: Who, f: Pick<Facility, "people">): boolean => roleOf(who, f) !== "crew";

/** "the consultant", "Dana Reyes", or "the grower" on the shared passcode: as a sentence names who did it. */
export const nameOf = (who: Who): string => (who.viewer === "rgs" ? "the consultant" : (who.person?.name ?? "the grower"));

/** The header's word for the session: "Consultant", "Dana Reyes · lead", "Grower". */
export function badge(who: Who, f: Pick<Facility, "people">): string {
  if (who.viewer === "rgs") return "Consultant";
  if (!who.person) return people(f).length ? "Shared passcode" : "Grower";
  return `${who.person.name} · ${who.person.role}`;
}

export type PersonProblem = "name" | "taken" | "passcode" | "full" | "lastlead";

/** A name is one line, and two people at one facility cannot share it. */
export function nameProblem(f: Pick<Facility, "people">, name: string, exceptId?: string): PersonProblem | null {
  if (!name.trim()) return "name";
  const loose = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return people(f).some((p) => p.id !== exceptId && loose(p.name) === loose(name)) ? "taken" : null;
}

/** Removing or demoting the only lead while the shared passcode is off would leave nobody who can manage the facility. */
export function leavesNoLead(f: Pick<Facility, "people" | "sharedOff">, id: string, next?: Role): boolean {
  const after = people(f)
    .filter((p) => p.id !== id || next)
    .map((p) => (p.id === id && next ? { ...p, role: next } : p));
  return !!f.sharedOff && !after.some((p) => p.role === "lead");
}

export const PERSON_PROBLEM: Record<PersonProblem, string> = {
  name: "Give the person a name.",
  taken: "Somebody at this facility already has that name.",
  passcode: `A passcode needs at least ${PERSON_PASSCODE_MIN} characters, and it cannot be one that already opens this facility.`,
  full: `A facility can list up to ${MAX_PEOPLE} people.`,
  lastlead: "That would leave no lead while the shared passcode is off. Turn the shared passcode back on first, or make somebody else a lead.",
};

/* ------------------------------ the history ------------------------------ */

/** One line of the history: who did what, in words, and where to see it. */
export function activity(facilityId: string, who: Who, text: string, href?: string, at: number = Date.now(), id: string = `act_${at.toString(36)}${Math.random().toString(36).slice(2, 8)}`): Activity {
  return {
    id,
    facilityId,
    at,
    by: who.viewer === "rgs" ? "rgs" : "client",
    ...(who.viewer === "client" && who.person ? { personId: who.person.id, name: who.person.name } : {}),
    text,
    ...(href ? { href } : {}),
  };
}

/** "The consultant", "Dana Reyes", "The grower (shared passcode)": the start of a history line. */
export const actor = (a: Pick<Activity, "by" | "name">): string => (a.by === "rgs" ? "The consultant" : (a.name ?? "The grower (shared passcode)"));
