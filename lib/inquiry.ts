import { emailLooksReal } from "./forms";

/**
 * The public inquiry form's rules, apart from the page and the action so they
 * can be tested. The boxes stay free text ("6 to 8" rooms is an honest
 * answer). Only a name and a way to answer are required.
 *
 * The action (submitInquiry in app/actions.ts) answers the form instead of
 * redirecting, so the home page can be a prerendered file. A refused send
 * comes back with what was typed, and the form draws it again with scripts on
 * or off.
 */

/** Every box, and how much of it is kept. */
export const INQUIRY_MAX = { name: 120, facility: 160, email: 200, phone: 40, lights: 40, rooms: 40, sensors: 60, state: 60, note: 3000 } as const;
export type InquiryBox = keyof typeof INQUIRY_MAX;

/** "contact" is neither an email nor a phone. "slow" is the hourly limit, not a box. */
export type InquiryProblem = "name" | "email" | "contact" | "slow";

export type InquiryState = {
  sent?: boolean;
  problems?: InquiryProblem[];
  /** What was typed, as it was typed, so a refused form keeps it. */
  values?: Partial<Record<InquiryBox, string>>;
  /** When the answer was made. A new answer draws the form again from `values`. */
  at?: number;
};

/** What is wrong with a send, in the order the boxes come. The values arrive trimmed. */
export function inquiryProblems(v: { name: string; email: string; phone: string }): InquiryProblem[] {
  const out: InquiryProblem[] = [];
  if (!v.name) out.push("name");
  // A typed email is meant to be answered, so a broken one is refused even
  // when a phone came with it. Jake would otherwise write to an address that
  // does not exist.
  if (v.email && !emailLooksReal(v.email)) out.push("email");
  else if (!v.email && !v.phone) out.push("contact");
  return out;
}

/** The boxes as typed, untrimmed and cut to their limits, to put back in a refused form. */
export function typedInquiry(fd: FormData): Partial<Record<InquiryBox, string>> {
  const out: Partial<Record<InquiryBox, string>> = {};
  for (const [box, max] of Object.entries(INQUIRY_MAX) as [InquiryBox, number][]) {
    const v = fd.get(box);
    if (typeof v === "string" && v) out[box] = v.slice(0, max);
  }
  return out;
}

/**
 * The one-press token for a send that came without one. With scripts off the
 * home page is a prerendered file and carries no token, and the thanks is
 * drawn straight from the post, so a reload, or Back and send again, posts
 * the same words a second time. The same caller with the same words makes
 * the same token, and once() takes the second post as the repeat it is. A
 * changed word makes a new one; a space at either end does not, since the
 * action stores each box trimmed. 32 hex characters, the shape OnceToken
 * writes.
 */
export async function repeatToken(caller: string, values: Partial<Record<InquiryBox, string>>): Promise<string> {
  const words = Object.entries(values).map(([box, v]) => [box, (v ?? "").trim()]);
  const sum = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${caller}\n${JSON.stringify(words)}`));
  return Array.from(new Uint8Array(sum).subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A count of lights or rooms carried in an address: a whole number above zero, or "". */
export function wholeCount(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 && n <= 100_000 ? String(n) : "";
}

/** The inquiry form's address, carrying the estimator's two numbers for the form to fill in. */
export function inquiryHref(lights: unknown, rooms: unknown): string {
  const q = new URLSearchParams();
  const l = wholeCount(lights);
  const r = wholeCount(rooms);
  if (l) q.set("lights", l);
  if (r) q.set("rooms", r);
  const s = q.toString();
  return `/${s ? `?${s}` : ""}#inquiry`;
}
