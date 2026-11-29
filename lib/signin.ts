import { safePath, SLUG, slugify } from "./forms";
import type { Limiter } from "./ratelimit";

/**
 * The parts of signing in that need no server: which facility a typed name
 * means, how wrong tries are counted, where a sign-in may lead afterwards,
 * and the sentences the two doors say. app/actions.ts and the sign-in pages
 * use them; lib/__tests__/signin.test.ts holds them to it.
 */

/* ------------------------------ the typed name ------------------------------ */

/** A name with case, spaces, hyphens, other marks and accents dropped: "Lakeside Farm", "lakeside-farm" and "LAKESIDE farm" are one. */
export const looseName = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

type Named = { id: string; slug: string; name: string };
type Look<F> = { bySlug: (slug: string) => Promise<F | null>; all: () => Promise<F[]> };
/** The facilities a typed name can mean: the one it is the sign-in name of, and the others. */
export type Candidates<F> = { exact: F | null; loose: F[] };

/**
 * The facilities a typed sign-in name can mean.
 *
 * `exact` is the one whose sign-in name it is, typed in any case. The typed
 * text is never slugified before this lookup: a sign-in name cut at 40
 * characters can end in a hyphen that slugify drops.
 *
 * `loose` holds the others. First the one whose sign-in name is made from
 * the typed text, which is how a sign-in name is made unless the consultant
 * chose another. Then up to three whose name, as the app shows it, or
 * sign-in name matches once case, spaces and hyphens are ignored. Names are
 * not unique, so the passcode is tried on each (opened).
 */
export async function facilitiesNamed<F extends Named>(typed: string, look: Look<F>): Promise<Candidates<F>> {
  const lower = typed.trim().toLowerCase();
  const exact = SLUG.test(lower) ? await look.bySlug(lower) : null;
  const made = slugify(typed);
  const madeFrom = !exact && made !== lower && SLUG.test(made) ? await look.bySlug(made) : null;
  const key = looseName(typed);
  const others = key
    ? (await look.all()).filter((f) => f.id !== exact?.id && f.id !== madeFrom?.id && (looseName(f.name) === key || looseName(f.slug) === key)).slice(0, 3)
    : [];
  return { exact, loose: madeFrom ? [madeFrom, ...others] : others };
}

/**
 * The facility the passcode opens, of those a typed name can mean, or null.
 * The exact sign-in name wins when the passcode fits it, since its grower
 * must be able to sign in with what they were given. Otherwise exactly one
 * of the others must take the passcode. Two facilities with one name and one
 * passcode cannot be told apart by that name, so it opens neither, and each
 * still opens by its sign-in name.
 */
export function opened<F>(named: Candidates<F>, fits: (f: F) => boolean): F | null {
  if (named.exact && fits(named.exact)) return named.exact;
  const hits = named.loose.filter(fits);
  return hits.length === 1 ? hits[0] : null;
}

/* ------------------------------ counting wrong tries ------------------------------ */

const MINUTE = 60 * 1000;

/**
 * The grower door's limits. Wrong tries are counted per caller address and
 * facility, five in ten minutes as before 2026-11-28, so a crew on one
 * connection mistyping at their own facility never holds up anybody else's.
 * They are also counted per facility from every address together, thirty an
 * hour like the consultant door, so many addresses cannot sweep one
 * facility's passcode. And per address over every name, twenty in ten
 * minutes, refused tries included, so one address cannot sweep many
 * facilities. An address past that is turned away before the store is read
 * (signInGrower), so a loop cannot keep the database busy either.
 *
 * A right passcode clears only its own address's count at its own facility.
 * Before, it cleared the address's whole count, so a grower who knew one
 * passcode (the demo's is published) could guess another facility's without
 * limit: four wrong, one right, four wrong, for ever.
 */
export const GROWER_LIMITS = {
  address: { windowMs: 10 * MINUTE, max: 20 },
  pair: { windowMs: 10 * MINUTE, max: 5 },
  door: { windowMs: 60 * MINUTE, max: 30 },
};

/** The consultant door's, unchanged in number and kept apart from the growers': five per address in ten minutes, thirty an hour from everyone. */
export const ADMIN_LIMITS = {
  address: { windowMs: 10 * MINUTE, max: 5 },
  door: { windowMs: 60 * MINUTE, max: 30 },
};

export type Counter = readonly [Limiter, string];

/**
 * What a grower try counts against: each facility the name could mean, by
 * its sign-in name, or the boiled-down name itself when it means none. A
 * name nobody has is counted exactly like one somebody has, so the limits
 * cannot be used to find out which names exist.
 */
export const doorsFor = (slugs: string[], typed: string): string[] => (slugs.length ? slugs : [`?${looseName(typed)}`]);

export function growerCounters(l: { address: Limiter; pair: Limiter; door: Limiter }, address: string, doors: readonly string[]): Counter[] {
  return [[l.address, address], ...doors.flatMap((d): Counter[] => [[l.pair, `${address}|${d}`], [l.door, d]])];
}

/**
 * Count one try on every counter, before the passcode is checked. When any
 * counter is spent nothing is counted and the answer is the seconds to wait;
 * otherwise 0. Call it after the last await and before the check: with no
 * await in between, two tries sent at the same moment cannot both find the
 * last free one, which they could while the count came after the lookup.
 */
export function takeTry(counters: readonly Counter[]): number {
  const spent = counters.filter(([l, k]) => !l.allowed(k));
  if (spent.length) return Math.max(...spent.map(([l, k]) => l.retryAfterSec(k)));
  for (const [l, k] of counters) l.fail(k);
  return 0;
}

/** The passcode was right: the try is handed back on every counter. Clearing the caller's own count is the caller's to do. */
export function giveBack(counters: readonly Counter[]): void {
  for (const [l, k] of counters) l.undo(k);
}

/** Tries left before a wait: the fewest any counter has. */
export const triesLeft = (counters: readonly Counter[]): number => Math.min(...counters.map(([l, k]) => l.left(k)));

/** Seconds until every spent counter frees up again, 0 when none is spent. */
export const waitSec = (counters: readonly Counter[]): number =>
  Math.max(0, ...counters.filter(([l, k]) => l.left(k) === 0).map(([l, k]) => l.retryAfterSec(k)));

/** Whole minutes for a wait, rounded up, for the address and the sentence. */
export const minutes = (sec: number): number => Math.max(1, Math.ceil(sec / 60));

export type Attempt<T> = { ok: T } | { slow: number } | { left: number; wait: number };

/**
 * One try at a door, as both doors run it: counted, checked, and handed back
 * when it was right. `check` returns what the passcode opened, or null. It
 * must not await (scrypt runs synchronously). Waits are in seconds. A caller
 * that may forget its own count after a right try does so itself.
 */
export function attempt<T>(counters: readonly Counter[], check: () => T | null): Attempt<T> {
  const slow = takeTry(counters);
  if (slow) return { slow };
  const ok = check();
  if (ok === null) {
    const left = triesLeft(counters);
    return { left, wait: left ? 0 : waitSec(counters) };
  }
  giveBack(counters);
  return { ok };
}

type GrowerLimiters = { address: Limiter; pair: Limiter; door: Limiter };

/**
 * One try at the grower door (clientLogin). On a right one, only this
 * address's count at the facility it opened is forgotten. It used to be the
 * address's whole count, so anybody who knew one passcode (the demo's is
 * published) could guess another facility's without limit: four wrong, one
 * right, four wrong, for ever.
 */
export function growerAttempt<T extends { slug: string }>(l: GrowerLimiters, address: string, doors: string[], check: () => T | null): Attempt<T> {
  const tried = attempt(growerCounters(l, address, doors), check);
  if ("ok" in tried) l.pair.clear(`${address}|${tried.ok.slug}`);
  return tried;
}

/**
 * clientLogin's whole try, from the typed name to what the passcode opened.
 * `check` gets the facilities the name can mean and must not await.
 *
 * An address that has used its tries is turned away before the store is
 * read. A try refused after the read counts against the address as well:
 * otherwise an address that kept sending one facility's name would stop at
 * five counted tries, never reach the address limit, and read the store on
 * every refusal.
 */
export async function signInGrower<F extends Named>(
  l: GrowerLimiters,
  address: string,
  typed: string,
  look: Look<F>,
  check: (named: Candidates<F>) => F | null
): Promise<Attempt<F>> {
  if (!l.address.allowed(address)) return { slow: l.address.retryAfterSec(address) };
  const named: Candidates<F> = typed ? await facilitiesNamed(typed, look) : { exact: null, loose: [] };
  const all = named.exact ? [named.exact, ...named.loose] : named.loose;
  // The last await is above: the try is counted and checked in one go (takeTry).
  const tried = growerAttempt(l, address, doorsFor(all.map((f) => f.slug), typed), () => check(named));
  if ("slow" in tried) l.address.fail(address);
  return tried;
}

/** One try at the consultant door (adminLogin). Whoever gets in holds the consultant passcode, so forgetting their address's wrong tries opens nothing. */
export function adminAttempt(l: { address: Limiter; door: Limiter }, address: string, check: () => boolean): Attempt<true> {
  const tried = attempt<true>(
    [
      [l.address, address],
      [l.door, "all"],
    ],
    () => (check() ? true : null)
  );
  if ("ok" in tried) l.address.clear(address);
  return tried;
}

/* ------------------------------ where a sign-in leads ------------------------------ */

/**
 * The page a request was for, as a path to come back to after signing in:
 * without the router's own marker or a one-time outcome (err, saved), so the
 * form comes back as it was and not with an old message on it.
 */
export function returnPath(url: { pathname: string; search: string }): string {
  const p = new URLSearchParams(url.search);
  for (const k of ["_rsc", "err", "saved"]) p.delete(k);
  const s = p.toString();
  return url.pathname + (s ? `?${s}` : "");
}

/**
 * A page of this facility: the only place a grower's sign-in may lead.
 * safePath already keeps it on this site (the README records the two open
 * redirects closed on 2026-11-04); this keeps it inside the facility too.
 */
export function facilityPath(path: string, slug: string): boolean {
  const home = `/f/${slug}`;
  if (!SLUG.test(slug) || path.length > 400 || safePath(path, "") !== path || /\.\.|%2e/i.test(path)) return false;
  return path === home || (path.startsWith(home) && "/?#".includes(path[home.length]));
}

/** The facility a path belongs to, or null. */
export function facilityOf(path: string): string | null {
  const m = /^\/f\/([a-z0-9][a-z0-9-]{1,39})(?:[/?#]|$)/.exec(path);
  return m && facilityPath(path, m[1]) ? m[1] : null;
}

/* ------------------------------ what the doors say ------------------------------ */

/** A count read back from the address: a whole number from 0 to max, else null. */
export function readCount(v: string | string[] | undefined, max: number): number | null {
  const n = typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
}

export function waitLine(min: number | null): string {
  if (!min) return "Wait a few minutes and try again.";
  return `Try again in ${min} minute${min === 1 ? "" : "s"}.`;
}

/** After a wrong try: how many are left, or how long to wait when none are. */
export function leftLine(left: number | null, min: number | null): string {
  if (left === null) return "";
  if (left > 1) return `${left} tries left.`;
  if (left === 1) return "1 try left.";
  return waitLine(min);
}
