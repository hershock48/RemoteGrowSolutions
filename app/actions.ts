"use server";

import { redirect } from "next/navigation";
import { adminMatches, clearCookies, facilityMatches, setAdminCookie, setClientCookie, whoMatches } from "@/lib/auth";
import { q, safePath, str } from "@/lib/forms";
import { inquiryProblems, repeatToken, typedInquiry, type InquiryState } from "@/lib/inquiry";
import { once } from "@/lib/once";
import { activity } from "@/lib/people";
import { clientKey, limiter } from "@/lib/ratelimit";
import { adminAttempt, ADMIN_LIMITS, facilityPath, GROWER_LIMITS, minutes, opened, signInGrower } from "@/lib/signin";
import { newId, store } from "@/lib/store";
import type { Facility, Inquiry, Person } from "@/lib/types";

/**
 * The public side's server actions: the inquiry form and the two doors.
 *
 * Plain <form action={...}> everywhere, so every form on the site submits with
 * JavaScript off. The doors carry their outcome in the query string, and a failed
 * login lands back on the same page with a sentence rather than a dead
 * button. Validation here is the real validation; the browser's is a hint.
 * The inquiry form answers in place instead (submitInquiry says why).
 */

/** Wrong tries at the grower door: per address, per address and facility, and per facility from everyone (lib/signin.ts GROWER_LIMITS). */
const growerTries = {
  address: limiter("login-address", GROWER_LIMITS.address),
  pair: limiter("login-facility", GROWER_LIMITS.pair),
  door: limiter("facility-door", GROWER_LIMITS.door),
};
const adminTries = {
  /** Wrong tries at the consultant door from one address, counted apart from the growers'. */
  address: limiter("admin-login", ADMIN_LIMITS.address),
  /**
   * Wrong guesses at the consultant door from EVERYONE together. The limit
   * above is per address, and a guesser with many addresses gets five tries
   * from each. This one does not care where a guess came from. Thirty an hour
   * is far more than a person mistyping and makes a sweep of a short passcode
   * take weeks per server process instead of minutes. The cost is that
   * someone hammering the door can hold it shut for the consultant too, for
   * up to an hour; that is the trade the MI Gas admin page already makes.
   * Held in memory like the other, so it slows a guesser and does not stop
   * one: a long passcode does. Each facility's door has the same count of
   * its own (lib/signin.ts).
   */
  door: limiter("admin-door", ADMIN_LIMITS.door),
};
/** No passcode opens it. A name that means no facility is checked against it, so that answer takes as long as a real one. */
const NOBODY = { passcodeSalt: "rgs-nobody", passcodeHash: "v2$none" } as Facility;
/** The one unauthenticated write on the site. Ten an hour from one address is a person; more is a loop. */
const inquiries = limiter("inquiry", { windowMs: 60 * 60 * 1000, max: 10 });

/**
 * The inquiry form's action (components/InquiryForm, through useActionState).
 * Unlike the doors below it answers the form rather than redirecting: the
 * answer carries what was typed, so a refused form keeps it, and the home page
 * reads no query string and can be a prerendered file. With scripts off the
 * browser posts to /#inquiry and the page is drawn with the same answer.
 */
export async function submitInquiry(_prev: InquiryState, fd: FormData): Promise<InquiryState> {
  const values = typedInquiry(fd);
  const key = await clientKey();
  if (!inquiries.allowed(key)) return { problems: ["slow"], values, at: Date.now() };
  inquiries.fail(key);
  const name = str(fd, "name", 120);
  const email = str(fd, "email", 200);
  const phone = str(fd, "phone", 40);
  const problems = inquiryProblems({ name, email, phone });
  if (problems.length) return { problems, values, at: Date.now() };
  // A second press of the same send: the first one is saving it. A send with
  // no token (scripts off) is known by its caller and its words instead, so
  // a reload of the thanks does not store it twice.
  if (!(await once(fd.get("once") || (await repeatToken(key, values))))) return { sent: true };
  const row: Inquiry = {
    id: newId("inq"),
    name,
    email,
    phone,
    facility: str(fd, "facility", 160),
    state: str(fd, "state", 60),
    lights: str(fd, "lights", 40),
    rooms: str(fd, "rooms", 40),
    sensors: str(fd, "sensors", 60),
    note: str(fd, "note", 3000),
    createdAt: Date.now(),
    status: "new",
  };
  await store.saveInquiry(row);
  // The inquiry is in the consultant's inbox at /admin. No mail leaves this
  // build yet; the README names that as a Jake decision (which mailbox).
  console.log(`[rgs] inquiry ${row.id} from ${row.name} <${row.email}> ${row.phone} ${row.facility} ${row.lights} lights / ${row.rooms} rooms`);
  return { sent: true };
}

/**
 * The grower door. The name box takes the facility's sign-in name or its name
 * as the app shows it (lib/signin.ts facilitiesNamed); every wrong pair is one
 * wrong try, and the answer never says which half was wrong. A sign-in lands
 * on `next` when it is a page of that facility, so somebody sent here from a
 * page or a form goes back to it.
 */
export async function clientLogin(fd: FormData): Promise<void> {
  const typed = str(fd, "slug", 120);
  const passcode = str(fd, "passcode", 200);
  const next = str(fd, "next", 400);
  const look = { bySlug: (s: string) => store.facilityBySlug(s), all: () => store.listFacilities() };
  // Whose passcode it was at the facility it opened: the shared one or a person's (lib/people.ts).
  const whose = new Map<string, { person?: Person }>();
  const tried = await signInGrower(growerTries, await clientKey(), typed, look, (named) => {
    if (!passcode) return null;
    if (!named.exact && !named.loose.length) facilityMatches(NOBODY, passcode);
    return opened(named, (f) => {
      const hit = whoMatches(f, passcode);
      if (hit) whose.set(f.id, hit);
      return !!hit;
    });
  });
  if ("slow" in tried) redirect(`/login${q({ slug: typed, next, err: "slow", wait: String(minutes(tried.slow)) })}`);
  if ("left" in tried) redirect(`/login${q({ slug: typed, next, err: "no", left: String(tried.left), wait: tried.wait ? String(minutes(tried.wait)) : undefined })}`);
  const f = tried.ok;
  const person = whose.get(f.id)?.person;
  await setClientCookie(f, person);
  // A history line that cannot be written never keeps somebody out.
  if (person) await store.logActivity(activity(f.id, { viewer: "client", person }, "signed in")).catch((e) => console.error("[rgs] the history line was not written:", e));
  redirect(facilityPath(next, f.slug) ? next : `/f/${f.slug}`);
}

export async function adminLogin(fd: FormData): Promise<void> {
  const passcode = str(fd, "passcode", 200);
  const next = str(fd, "next", 400);
  const tried = adminAttempt(adminTries, await clientKey(), () => !!passcode && adminMatches(passcode));
  if ("slow" in tried) redirect(`/admin/login${q({ err: "slow", next, wait: String(minutes(tried.slow)) })}`);
  if ("left" in tried) redirect(`/admin/login${q({ err: "no", next, left: String(tried.left), wait: tried.wait ? String(minutes(tried.wait)) : undefined })}`);
  await setAdminCookie();
  redirect(safePath(next, "/admin"));
}

export async function logout(): Promise<void> {
  await clearCookies();
  redirect("/");
}
