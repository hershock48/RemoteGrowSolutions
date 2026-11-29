/**
 * One press, one record. A form that creates something carries a fresh random
 * token in a hidden field (components/OnceToken.tsx), and its action asks
 * once() before it writes. once() is true the first time a token is seen and
 * false for every repeat, so a double tap, or a form the browser sends twice
 * on a slow line, makes one record instead of two.
 *
 *   export async function createThing(fd: FormData) {
 *     ...gate and read the form...
 *     if (!(await once(fd.get("once")))) redirect(where the first one lands);
 *     ...write...
 *   }
 *
 * A post with no token is let through (true): a tab opened before forms
 * carried one keeps working. So is a token that does not look like one of
 * ours; it is not stored.
 *
 * Tokens are kept in a small table (lib/schema.ts) for a day and pruned now
 * and then by the calls themselves. Server only: it reaches the database
 * through lib/store.ts. A client component must not import this file.
 */

export const ONCE_FIELD = "once";

/** OnceToken writes 32 hex characters. A value outside this shape is not stored. */
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;
const HOUR_MS = 3_600_000;

type Querier = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

let prunedAt = 0;

/** Drop tokens older than a day. A repeat comes within seconds; a day is plenty. */
export async function pruneTokens(db: Querier): Promise<void> {
  await db.query(`DELETE FROM once_tokens WHERE at < now() - interval '1 day'`);
}

/** The table work, apart from the store, so the tests can run it on PGlite. */
export async function claimToken(db: Querier, token: string, now: number = Date.now()): Promise<boolean> {
  const { rows } = await db.query(`INSERT INTO once_tokens (token) VALUES ($1) ON CONFLICT (token) DO NOTHING RETURNING token`, [token]);
  if (now - prunedAt >= HOUR_MS) {
    prunedAt = now;
    // A failed prune costs a few rows of space, never the save it rides on.
    await pruneTokens(db).catch(() => {});
  }
  return rows.length > 0;
}

/**
 * True the first time this token is seen, false after. `db` is for the tests;
 * the app leaves it out and the store's database is used.
 */
export async function once(token: FormDataEntryValue | null, db?: Querier): Promise<boolean> {
  if (typeof token !== "string" || !TOKEN.test(token)) return true;
  if (db) return claimToken(db, token);
  // Imported here, not at the top, so this file can be tested without the
  // server-only store and the store can import claimToken from it.
  const { claimOnce } = await import("./store");
  return claimOnce(token);
}
