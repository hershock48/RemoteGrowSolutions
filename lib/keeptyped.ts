/**
 * The decisions behind components/KeepTyped.tsx, with no browser in them so
 * they can be tested. A copy is what a form held, box by box, saved in the
 * browser while the person typed.
 *
 * What happens when the form is drawn, in order:
 *   done            the page says the save went through: the copy is dropped.
 *   no copy, or a copy the form already shows: nothing to put back.
 *   typed, never sent: kept, not offered.
 *   refused (?err=) this form's send was turned down: the copy goes back in.
 *   sent            the form was sent and never confirmed (the page failed,
 *                   the sign-in ran out, the wifi dropped): offer it back.
 */

/** Box name to its values in page order. A checkbox or radio name holds the values that were ticked. */
export type Fields = Record<string, string[]>;

export type Copy = {
  /** When the copy was last written. */
  at: number;
  /** When the form was sent with these values, if it was. */
  sent?: number;
  /** The address (path and query) the form was sent from. */
  from?: string;
  /** Names of file boxes that had a file picked. A file cannot be kept. */
  files?: string[];
  fields: Fields;
};

export type Plan = "none" | "clear" | "restore" | "offer";

/** A copy older than this is never offered or put back. */
export const MAX_AGE_MS = 7 * 86_400_000;

export const storageKey = (id: string) => `keep:${id}`;

/** A stored copy, or null when there is none, it is too old, or it is not one of ours. */
export function readCopy(raw: string | null | undefined, now: number): Copy | null {
  if (!raw) return null;
  let c: unknown;
  try {
    c = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!c || typeof c !== "object") return null;
  const { at, sent, from, files, fields } = c as Record<string, unknown>;
  if (typeof at !== "number" || !Number.isFinite(at) || now - at > MAX_AGE_MS) return null;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return null;
  for (const v of Object.values(fields)) if (!Array.isArray(v) || v.some((s) => typeof s !== "string")) return null;
  return {
    at,
    sent: typeof sent === "number" ? sent : undefined,
    from: typeof from === "string" ? from : undefined,
    files: Array.isArray(files) ? files.filter((f): f is string => typeof f === "string") : undefined,
    fields: fields as Fields,
  };
}

/**
 * Two values of one box read the same: the same text once trimmed, or the
 * same number ("2.2" and "2.20"). The room form's check for a save made
 * while it was open (lib/roomform) reads boxes this way too, so the browser
 * and the server agree on which boxes a person typed in.
 */
export function readsSame(a: string | undefined, b: string | undefined): boolean {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  if (x === y) return true;
  if (x === "" || y === "") return false;
  const nx = Number(x);
  const ny = Number(y);
  return Number.isFinite(nx) && Number.isFinite(ny) && nx === ny;
}

/**
 * The boxes of `now` that read differently from what the page drew, for a
 * KeepTyped with `typedOnly`. A copy of only these, put back into a form
 * drawn from a newer save, changes what this person typed and leaves the
 * other save's values in every other box.
 */
export function typedBoxes(drawn: Fields, now: Fields): Fields {
  const out: Fields = {};
  for (const [name, values] of Object.entries(now)) {
    const was = drawn[name] ?? [];
    if (values.length !== was.length || values.some((v, i) => !readsSame(v, was[i]))) out[name] = values;
  }
  return out;
}

/** True when putting the copy back would change nothing on screen. A box the form no longer has is skipped. */
export function sameAs(copy: Fields, form: Fields): boolean {
  for (const [name, values] of Object.entries(copy)) {
    const now = form[name];
    if (!now) continue;
    if (values.length !== now.length || values.some((v, i) => v !== now[i])) return false;
  }
  return true;
}

/**
 * `here` is the address the form is drawn at. A page that says done speaks
 * for the send that brought the person there, not for a send made from that
 * same page which then failed: the address still says saved= from before.
 *
 * `offerUnsent` offers a copy that was typed and never sent as well, for a
 * form where a tap away loses real work (the day's entry). It is offered,
 * never put back on its own.
 */
export function plan({ copy, form, refused, done, here, offerUnsent = false }: { copy: Copy | null; form: Fields; refused: boolean; done: boolean; here?: string; offerUnsent?: boolean }): Plan {
  const sentFromHere = !!copy?.sent && copy.from !== undefined && copy.from === here;
  if (done && !sentFromHere) return "clear";
  if (!copy) return "none";
  // The form already shows it: a sent copy is then confirmed (an edit form
  // draws what was saved), and an unsent one is harmless.
  if (sameAs(copy.fields, form)) return copy.sent && !refused ? "clear" : "none";
  // Only a copy that was sent can be the one refused. A page holds several
  // forms, and err= names one of them.
  if (!copy.sent) return offerUnsent ? "offer" : "none";
  return refused ? "restore" : "offer";
}

/** The address says the server turned the save down. Every refusal in app/f/actions.ts adds err=. */
export const refusedBy = (search: string) => !!new URLSearchParams(search).get("err");

/** The address says a save went through. Every action that confirms one adds saved=. */
export const confirmedBy = (search: string) => new URLSearchParams(search).has("saved");

/** "9:14 AM" for a copy from today, "Nov 25, 9:14 AM" for an older one, on the person's own clock. */
export function savedAtLabel(at: number, now: number, timeZone?: string): string {
  const day = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(at).replace(/[   ](AM|PM)/, " $1");
  if (day(at) === day(now)) return time;
  return `${new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(at)}, ${time}`;
}
