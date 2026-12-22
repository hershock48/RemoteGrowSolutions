import "server-only";

import type { Activity, CalEvent, CallNote, Checkin, Cycle, Facility, Inquiry, Report, Room, SensorSeries, TaskTick } from "./types";
import { DEV_DATA_DIR, SCHEMA } from "./schema";
import { claimToken } from "./once";

/**
 * Storage, in the anchor/devine shape (glaze/catalog/apps.md) with one change
 * for the data this product keeps.
 *
 * THE SHAPE: every record is a jsonb document beside the few columns a query
 * needs (facility, room, day). The TypeScript types in lib/types.ts are the
 * schema; adding a field is editing the type. The columns exist only so a
 * week of check-ins or a month of calendar can be fetched by range instead of
 * by reading everything.
 *
 * THE CHANGE: anchor's fallback when no database URL is set is an in-memory
 * Map, fine for a leads queue and wrong for a product whose whole value is
 * history. The fallback here is PGlite, Postgres compiled to WebAssembly,
 * running in-process. In development it persists to .data/ on disk, so a
 * week of fake check-ins survives a restart and the same SQL that runs in
 * production runs on the laptop. On a deployment with no database it runs in
 * memory, and every screen says so, because a dashboard that forgets is worse
 * than one that says it has nowhere to write.
 *
 *   postgres        a database URL is set (Vercel > Storage > Neon, free tier,
 *                   on the hosting the client already has). Tables create
 *                   themselves on first use under an advisory lock.
 *   pglite-file     no URL, not production. .data/rgs on disk.
 *   pglite-memory   no URL, production. Warn on every screen.
 *
 * Both drivers answer the same `query(sql, params)` so nothing above this
 * line knows which one it got. jsonb parameters are cast in the SQL
 * (`$n::jsonb`) because PGlite types a JS string as text and will not coerce
 * it on its own.
 */

export type Backend = "postgres" | "pglite-file" | "pglite-memory";

type Row = Record<string, unknown>;
type Querier = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }> };

/* ------------------------------ drivers ------------------------------ */

/** Scooplist's connectionVar through anchor: the Vercel/Neon integration injects prefixed names. */
export function connectionVar(): string | null {
  const env = process.env;
  if (env.DATABASE_URL) return "DATABASE_URL";
  if (env.POSTGRES_URL) return "POSTGRES_URL";
  const keys = Object.keys(env).sort();
  return keys.find((k) => k.endsWith("_DATABASE_URL") && env[k]) ?? keys.find((k) => k.endsWith("_POSTGRES_URL") && env[k]) ?? null;
}

/**
 * Where the on-disk store lives. RGS_DATA_DIR is the override that lets a
 * production build (`next start`) on the laptop open the seeded store instead
 * of an empty in-memory one, which is how the gated screens get audited on a
 * real build. Never set it on a deployment.
 */
export function dataDir(): string | null {
  const set = process.env.RGS_DATA_DIR?.trim();
  if (set) return set;
  return process.env.NODE_ENV === "production" ? null : DEV_DATA_DIR;
}

export function backend(): Backend {
  if (connectionVar()) return "postgres";
  return dataDir() ? "pglite-file" : "pglite-memory";
}

type G = typeof globalThis & { __rgsDb?: Promise<Querier>; __rgsBackend?: Backend };

async function db(): Promise<Querier> {
  const g = globalThis as G;
  if (!g.__rgsDb) {
    g.__rgsDb = open().catch((err) => {
      // A failed init must not be cached (devine's rule): drop it so the next request retries.
      g.__rgsDb = undefined;
      throw err;
    });
  }
  return g.__rgsDb;
}

async function open(): Promise<Querier> {
  const which = backend();
  (globalThis as G).__rgsBackend = which;
  if (which === "postgres") {
    const { Pool } = await import("pg");
    const cs = process.env[connectionVar()!];
    const local = /localhost|127\.0\.0\.1|\[::1\]/.test(cs ?? "") || cs?.includes("sslmode=disable");
    const pool = new Pool({ connectionString: cs, ssl: local ? undefined : { rejectUnauthorized: false }, max: 3 });
    // Advisory lock: Next prerenders with several workers and IF NOT EXISTS is
    // not atomic against a concurrent creator (anchor's first facts deploy).
    await pool.query(`SELECT pg_advisory_xact_lock(4213702); ${SCHEMA}`).catch((err: { code?: string }) => {
      if (err.code === "23505" || err.code === "42P07") return;
      throw err;
    });
    return pool as unknown as Querier;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  let pg;
  if (which === "pglite-file") {
    // PGlite does not create the parent directory; the first run on a fresh clone would die on mkdir.
    const { mkdir } = await import("node:fs/promises");
    const { isAbsolute, join } = await import("node:path");
    const dir = dataDir()!;
    const full = isAbsolute(dir) ? dir : join(process.cwd(), dir);
    await mkdir(full, { recursive: true });
    pg = new PGlite(full);
  } else {
    pg = new PGlite();
  }
  await pg.exec(SCHEMA);
  const querier: Querier = {
    query: async (sql, params) => {
      const r = await pg.query(sql, params as never[]);
      return { rows: r.rows as Row[] };
    },
  };
  if (which === "pglite-memory") {
    // No database attached means nothing real can live here, so the deployment
    // is a demo: seed the demo facility on every cold start so the preview
    // link shows a working dashboard rather than an empty one. The moment a
    // database is attached this branch is never taken again.
    const { seedDemo } = await import("./demo");
    const { todayIn } = await import("./dates");
    const { SITE } = await import("./site");
    console.log(`[rgs] no database attached; ${await seedDemo(querier, todayIn(SITE.timezone))}`);
  }
  return querier;
}

/**
 * Write the demo facility into whatever store is attached, on the
 * consultant's say-so. On a demo deployment this happens by itself at start;
 * with a real database it is a button on /admin, so the demo can be shown
 * from the real link, and deleteDemoFacility takes it out again. A real
 * database never gets the two sample leads.
 */
export async function seedDemoFacility(today: string): Promise<string> {
  const { seedDemo } = await import("./demo");
  return seedDemo(await db(), today, { leads: backend() !== "postgres" });
}

/** The demo's rows and the sample leads out of the store. "other" when the name "demo" is a real facility's. */
export async function deleteDemoFacility(): Promise<"none" | "removed" | "other"> {
  const { removeDemo } = await import("./demo");
  return removeDemo(await db());
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** A form token's first use is true, every repeat false. Called through once() in lib/once.ts. */
export async function claimOnce(token: string): Promise<boolean> {
  return claimToken(await db(), token);
}

const j = (v: unknown) => JSON.stringify(v);

/* ------------------------------ records ------------------------------ */

export const store = {
  get backend(): Backend {
    return (globalThis as G).__rgsBackend ?? backend();
  },

  /* facilities */
  async createFacility(f: Facility) {
    const d = await db();
    await d.query(`INSERT INTO facilities (id, slug, created_at, data) VALUES ($1, $2, $3, $4::jsonb)`, [f.id, f.slug, f.createdAt, j(f)]);
  },
  async saveFacility(f: Facility) {
    const d = await db();
    await d.query(`UPDATE facilities SET slug = $2, data = $3::jsonb WHERE id = $1`, [f.id, f.slug, j(f)]);
  },
  async facilityBySlug(slug: string): Promise<Facility | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM facilities WHERE slug = $1`, [slug]);
    return rows.length ? (rows[0].data as Facility) : null;
  },
  async facilityById(id: string): Promise<Facility | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM facilities WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as Facility) : null;
  },
  async listFacilities(): Promise<Facility[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM facilities ORDER BY created_at ASC`);
    return rows.map((r) => r.data as Facility);
  },

  /*
   * Every facility at once, for the consultant home (loadBoards in
   * lib/load.ts and app/admin/page.tsx): one query each whatever the number
   * of facilities, where a dashboard per facility took five each.
   */
  async roomsOfAll(): Promise<Room[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM rooms ORDER BY created_at ASC`);
    return rows.map((r) => r.data as Room);
  },
  /** Newest first, as cycles() sorts them. */
  async activeCyclesOfAll(): Promise<Cycle[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM cycles WHERE status = 'active'`);
    return rows.map((r) => r.data as Cycle).sort((a, b) => b.createdAt - a.createdAt);
  },
  /** The latest few entries of every room still in use, newest first, as recentCheckins() keeps them. */
  async latestCheckinsOfAll(perRoom = 8): Promise<Checkin[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT c.data FROM rooms r
       CROSS JOIN LATERAL (SELECT data, day, at FROM checkins WHERE room_id = r.id ORDER BY day DESC, at DESC LIMIT $1) c
       WHERE r.data->>'archivedAt' IS NULL
       ORDER BY c.day DESC, c.at DESC`,
      [perRoom]
    );
    return rows.map((r) => r.data as Checkin);
  },
  /** What loadDashboard reads of the calendar, for every facility: every open item up to `to`, and every item, open or done, from `from` to `to`. */
  async eventsOfAll(from: string, to: string): Promise<CalEvent[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM events WHERE date <= $2 AND (date >= $1 OR data->>'doneAt' IS NULL) ORDER BY date ASC`, [from, to]);
    return rows.map((r) => r.data as CalEvent);
  },
  /** Each facility's newest call note, by the day the call was held. */
  async latestCallOfAll(): Promise<CallNote[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT DISTINCT ON (facility_id) data FROM call_notes ORDER BY facility_id, data->>'heldOn' DESC, week_of DESC`);
    return rows.map((r) => r.data as CallNote);
  },
  /** Every facility's entries for days on or after `day`, oldest first: the consultant's review queue (lib/review.ts). */
  async checkinsOfAllSince(day: string): Promise<Checkin[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM checkins WHERE day >= $1 ORDER BY day ASC, at ASC`, [day]);
    return rows.map((r) => r.data as Checkin);
  },
  /** Every facility's actions assigned from a review and not ticked done yet. */
  async openReviewActionsOfAll(): Promise<CalEvent[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM events WHERE data->>'source' = 'review' AND data->>'doneAt' IS NULL ORDER BY date ASC`);
    return rows.map((r) => r.data as CalEvent);
  },
  /** One facility's actions assigned from a review and not ticked done yet. */
  async openReviewActionsOf(facilityId: string): Promise<CalEvent[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM events WHERE facility_id = $1 AND data->>'source' = 'review' AND data->>'doneAt' IS NULL ORDER BY date ASC`, [facilityId]);
    return rows.map((r) => r.data as CalEvent);
  },
  /** Every facility's reports for the weeks starting on or after `weekOf`. */
  async reportsOfAllSince(weekOf: string): Promise<Report[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM reports WHERE week_of >= $1 ORDER BY week_of DESC`, [weekOf]);
    return rows.map((r) => r.data as Report);
  },

  /* rooms */
  async saveRoom(r: Room) {
    const d = await db();
    await d.query(
      `INSERT INTO rooms (id, facility_id, created_at, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
      [r.id, r.facilityId, r.createdAt, j(r)]
    );
  },
  async room(id: string): Promise<Room | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM rooms WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as Room) : null;
  },
  async rooms(facilityId: string): Promise<Room[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM rooms WHERE facility_id = $1 ORDER BY created_at ASC`, [facilityId]);
    return rows.map((r) => r.data as Room);
  },

  /* cycles */
  async saveCycle(c: Cycle) {
    const d = await db();
    await d.query(
      `INSERT INTO cycles (id, facility_id, room_id, status, data) VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, data = EXCLUDED.data`,
      [c.id, c.facilityId, c.roomId, c.status, j(c)]
    );
  },
  async cycles(facilityId: string): Promise<Cycle[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM cycles WHERE facility_id = $1`, [facilityId]);
    return rows.map((r) => r.data as Cycle).sort((a, b) => b.createdAt - a.createdAt);
  },
  async activeCycle(roomId: string): Promise<Cycle | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM cycles WHERE room_id = $1 AND status = 'active'`, [roomId]);
    const list = rows.map((r) => r.data as Cycle).sort((a, b) => b.createdAt - a.createdAt);
    return list[0] ?? null;
  },
  async cycle(id: string): Promise<Cycle | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM cycles WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as Cycle) : null;
  },
  /** Only for a run that holds nothing: no entries and no weight (removeRun checks). */
  async deleteCycle(id: string) {
    const d = await db();
    await d.query(`DELETE FROM cycles WHERE id = $1`, [id]);
  },

  /* check-ins */
  async saveCheckin(c: Checkin) {
    const d = await db();
    await d.query(
      `INSERT INTO checkins (id, facility_id, room_id, day, at, data) VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
      [c.id, c.facilityId, c.roomId, c.day, c.at, j(c)]
    );
  },
  async checkinsForRoom(roomId: string, limit = 60): Promise<Checkin[]> {
    const d = await db();
    // By the reading's day first, then submit time: a back-filled Monday entered
    // on Wednesday must not become "the latest reading" and drive the rules.
    const { rows } = await d.query(`SELECT data FROM checkins WHERE room_id = $1 ORDER BY day DESC, at DESC LIMIT $2`, [roomId, limit]);
    return rows.map((r) => r.data as Checkin);
  },
  /**
   * Every entry that can belong to one run, newest first: the ones that carry
   * the run's id, wherever their date falls, and everything dated inside
   * [fromDay, toDay], which is how an entry saved before entries carried a run
   * id is placed. lib/series.ts runReadings makes the final cut. `through`
   * stops at a day for a page that shows the run only as far as that day (a
   * weekly report).
   */
  async checkinsForRun(roomId: string, cycleId: string, fromDay: string, toDay: string, through?: string): Promise<Checkin[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM checkins WHERE room_id = $1 AND (data->>'cycleId' = $2 OR (day >= $3 AND day <= $4))${through ? " AND day <= $5" : ""} ORDER BY day DESC, at DESC`,
      through ? [roomId, cycleId, fromDay, toDay, through] : [roomId, cycleId, fromDay, toDay]
    );
    return rows.map((r) => r.data as Checkin);
  },
  /**
   * The runs that have at least one entry: what Compare can draw. An entry
   * belongs by its run id, or, from before entries carried one, by its day
   * inside the run's dates, as lib/series.ts runReadings places it.
   */
  async runsWithEntries(facilityId: string): Promise<Set<string>> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT DISTINCT c.id FROM cycles c JOIN checkins k ON k.room_id = c.room_id
       WHERE c.facility_id = $1 AND (k.data->>'cycleId' = c.id OR (NOT (k.data ? 'cycleId') AND k.day >= c.data->>'flipDate' AND k.day <= COALESCE(c.data->>'harvestedOn', '9999-12-31')))`,
      [facilityId]
    );
    return new Set(rows.map((r) => String(r.id)));
  },
  /** Newest first, across the facility, inside [fromDay, toDay]. */
  async checkinsBetween(facilityId: string, fromDay: string, toDay: string): Promise<Checkin[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM checkins WHERE facility_id = $1 AND day >= $2 AND day <= $3 ORDER BY day DESC, at DESC`,
      [facilityId, fromDay, toDay]
    );
    return rows.map((r) => r.data as Checkin);
  },
  /** The latest few per room, newest first, for the rules engine. */
  async recentCheckins(facilityId: string, perRoom = 8): Promise<Map<string, Checkin[]>> {
    const d = await db();
    // Eight a room, not four: entries are per day and often partial, so the
    // rules look across a week of them for each reading (lib/rules.ts).
    // Each room's own latest, read down the checkins_room_day index. The
    // facility's newest 800 were read to keep 80, and a room that had gone
    // quiet fell outside them and read as having no data at all. No
    // facility_id test inside: a room's entries are all its facility's, and
    // the extra test turns the index walk into a scan and a sort.
    const { rows } = await d.query(
      `SELECT c.data FROM rooms r CROSS JOIN LATERAL (SELECT data, day, at FROM checkins WHERE room_id = r.id ORDER BY day DESC, at DESC LIMIT $2) c
       WHERE r.facility_id = $1 ORDER BY c.day DESC, c.at DESC`,
      [facilityId, perRoom]
    );
    const out = new Map<string, Checkin[]>();
    for (const r of rows) {
      const c = r.data as Checkin;
      const list = out.get(c.roomId) ?? [];
      if (list.length < perRoom) {
        list.push(c);
        out.set(c.roomId, list);
      }
    }
    return out;
  },
  /** The one entry a room has for a day. Entering more that day adds to it. */
  async checkinForDay(roomId: string, day: string): Promise<Checkin | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM checkins WHERE room_id = $1 AND day = $2 ORDER BY at DESC LIMIT 1`, [roomId, day]);
    return rows.length ? (rows[0].data as Checkin) : null;
  },
  async deleteCheckin(id: string) {
    const d = await db();
    await d.query(`DELETE FROM checkins WHERE id = $1`, [id]);
  },
  async checkin(id: string): Promise<Checkin | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM checkins WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as Checkin) : null;
  },

  /* calendar */
  async saveEvent(e: CalEvent) {
    const d = await db();
    await d.query(
      `INSERT INTO events (id, facility_id, date, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, data = EXCLUDED.data`,
      [e.id, e.facilityId, e.date, j(e)]
    );
  },
  async deleteEvent(id: string) {
    const d = await db();
    await d.query(`DELETE FROM events WHERE id = $1`, [id]);
  },
  async event(id: string): Promise<CalEvent | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM events WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as CalEvent) : null;
  },
  async eventsByIds(ids: string[]): Promise<CalEvent[]> {
    if (!ids.length) return [];
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM events WHERE id = ANY(string_to_array($1, ','))`, [ids.join(",")]);
    return rows.map((r) => r.data as CalEvent);
  },
  async eventsBetween(facilityId: string, fromDate: string, toDate: string): Promise<CalEvent[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM events WHERE facility_id = $1 AND date >= $2 AND date <= $3 ORDER BY date ASC`,
      [facilityId, fromDate, toDate]
    );
    return rows.map((r) => r.data as CalEvent);
  },
  /** The items one run wrote (its flip and planned harvest), wherever their dates have moved to. */
  async eventsForCycle(facilityId: string, cycleId: string): Promise<CalEvent[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM events WHERE facility_id = $1 AND data->>'cycleId' = $2 ORDER BY date ASC`, [facilityId, cycleId]);
    return rows.map((r) => r.data as CalEvent);
  },
  /** Open tasks dated before a day: the overdue list. */
  async openEventsBefore(facilityId: string, day: string): Promise<CalEvent[]> {
    const d = await db();
    // Done items are left in the database: this read the facility's whole
    // past calendar on every view to keep a handful. Unticking deletes doneAt
    // (toggleEvent), so a missing doneAt is open. No LIMIT: the overdue flag
    // counts every open item and names the oldest.
    const { rows } = await d.query(`SELECT data FROM events WHERE facility_id = $1 AND date < $2 AND data->>'doneAt' IS NULL ORDER BY date ASC`, [facilityId, day]);
    return rows.map((r) => r.data as CalEvent);
  },

  /* calls */
  async saveCall(n: CallNote) {
    const d = await db();
    await d.query(
      `INSERT INTO call_notes (id, facility_id, week_of, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET week_of = EXCLUDED.week_of, data = EXCLUDED.data`,
      [n.id, n.facilityId, n.weekOf, j(n)]
    );
  },
  /**
   * Newest first. `delivered` keeps the ones a grower may read. `limit` reads
   * only the newest few, for a page that shows those and says how many there
   * are (countCalls). Two calls in one week list the later first.
   */
  async calls(facilityId: string, { delivered = false, limit }: { delivered?: boolean; limit?: number } = {}): Promise<CallNote[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM call_notes WHERE facility_id = $1${delivered ? ` AND data->>'approvedAt' IS NOT NULL` : ""} ORDER BY week_of DESC, data->>'heldOn' DESC${limit ? " LIMIT $2" : ""}`,
      limit ? [facilityId, limit] : [facilityId]
    );
    return rows.map((r) => r.data as CallNote);
  },
  async countCalls(facilityId: string, { delivered = false }: { delivered?: boolean } = {}): Promise<number> {
    const d = await db();
    const { rows } = await d.query(`SELECT count(*)::int AS n FROM call_notes WHERE facility_id = $1${delivered ? ` AND data->>'approvedAt' IS NOT NULL` : ""}`, [facilityId]);
    return Number(rows[0]?.n ?? 0);
  },
  async call(id: string): Promise<CallNote | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM call_notes WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as CallNote) : null;
  },
  /** Calendar items a call note can own: the ones carrying its id, and call items from before items carried one. */
  async callEvents(facilityId: string, callId: string): Promise<CalEvent[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM events WHERE facility_id = $1 AND (data->>'callId' = $2 OR (data->>'source' = 'call' AND data->>'callId' IS NULL))`,
      [facilityId, callId]
    );
    return rows.map((r) => r.data as CalEvent);
  },

  /* reports */
  async saveReport(r: Report) {
    const d = await db();
    await d.query(
      `INSERT INTO reports (id, facility_id, week_of, data) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (id) DO UPDATE SET week_of = EXCLUDED.week_of, data = EXCLUDED.data`,
      [r.id, r.facilityId, r.weekOf, j(r)]
    );
  },
  /**
   * Newest first. `approved` keeps the ones a grower may read. `limit` reads
   * only the newest few, for a page that shows those and says how many there
   * are (countReports).
   */
  async reports(facilityId: string, { approved = false, limit }: { approved?: boolean; limit?: number } = {}): Promise<Report[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM reports WHERE facility_id = $1${approved ? ` AND data->>'status' = 'approved'` : ""} ORDER BY week_of DESC${limit ? " LIMIT $2" : ""}`,
      limit ? [facilityId, limit] : [facilityId]
    );
    return rows.map((r) => r.data as Report);
  },
  async countReports(facilityId: string, { approved = false }: { approved?: boolean } = {}): Promise<number> {
    const d = await db();
    const { rows } = await d.query(`SELECT count(*)::int AS n FROM reports WHERE facility_id = $1${approved ? ` AND data->>'status' = 'approved'` : ""}`, [facilityId]);
    return Number(rows[0]?.n ?? 0);
  },
  async report(id: string): Promise<Report | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM reports WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as Report) : null;
  },
  async reportForWeek(facilityId: string, weekOf: string): Promise<Report | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM reports WHERE facility_id = $1 AND week_of = $2`, [facilityId, weekOf]);
    return rows.length ? (rows[0].data as Report) : null;
  },

  /* hand ticks on the task list */
  async ticksBetween(facilityId: string, fromPeriod: string, toPeriod: string): Promise<TaskTick[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM task_ticks WHERE facility_id = $1 AND period >= $2 AND period <= $3`, [facilityId, fromPeriod, toPeriod]);
    return rows.map((r) => r.data as TaskTick);
  },
  /** Tick it if it is not ticked, untick it if it is. Returns the new state. */
  async toggleTick(t: TaskTick): Promise<boolean> {
    const d = await db();
    const { rows } = await d.query(`SELECT id FROM task_ticks WHERE id = $1`, [t.id]);
    if (rows.length) {
      await d.query(`DELETE FROM task_ticks WHERE id = $1`, [t.id]);
      return false;
    }
    // A double press arrives as two requests that both saw no row. The second
    // insert must land softly, not as a duplicate-key error page.
    await d.query(`INSERT INTO task_ticks (id, facility_id, room_id, period, data) VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT (id) DO NOTHING`, [t.id, t.facilityId, t.roomId, t.period, j(t)]);
    return true;
  },
  /** Put a hand tick in the state wanted. Sent twice, it lands in the same place. */
  async setTick(t: TaskTick, on: boolean): Promise<void> {
    const d = await db();
    if (!on) await d.query(`DELETE FROM task_ticks WHERE id = $1`, [t.id]);
    else await d.query(`INSERT INTO task_ticks (id, facility_id, room_id, period, data) VALUES ($1, $2, $3, $4, $5::jsonb) ON CONFLICT (id) DO NOTHING`, [t.id, t.facilityId, t.roomId, t.period, j(t)]);
  },

  /* sensor exports */
  async saveSeries(s: SensorSeries) {
    const d = await db();
    await d.query(`INSERT INTO sensor_series (id, facility_id, room_id, uploaded_at, data) VALUES ($1, $2, $3, $4, $5::jsonb)`, [s.id, s.facilityId, s.roomId, s.uploadedAt, j(s)]);
  },
  async seriesForRoom(roomId: string, limit = 4): Promise<SensorSeries[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM sensor_series WHERE room_id = $1 ORDER BY uploaded_at DESC LIMIT $2`, [roomId, limit]);
    return rows.map((r) => r.data as SensorSeries);
  },
  /**
   * Who uploaded what and when, and the days its readings fall on, without the
   * points: enough to tick a task. A series' times are wall-clock ms, so a
   * reading's day is its time divided down to whole days.
   */
  async seriesSince(facilityId: string, sinceMs: number): Promise<{ roomId: string; kind: SensorSeries["kind"]; uploadedAt: number; days: string[] }[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT room_id, uploaded_at, data->>'kind' AS kind,
        (SELECT json_agg(DISTINCT floor((x #>> '{}')::numeric / 86400000)) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(data->'t') = 'array' THEN data->'t' ELSE '[]'::jsonb END) x WHERE jsonb_typeof(x) = 'number') AS days
       FROM sensor_series WHERE facility_id = $1 AND uploaded_at >= $2`,
      [facilityId, sinceMs]
    );
    const day = (n: unknown) => new Date(Number(n) * 86_400_000).toISOString().slice(0, 10);
    return rows.map((r) => ({
      roomId: String(r.room_id),
      kind: r.kind as SensorSeries["kind"],
      uploadedAt: Number(r.uploaded_at),
      days: (Array.isArray(r.days) ? r.days : []).filter((n) => Number.isFinite(Number(n))).map(day),
    }));
  },
  /**
   * Each export's first and last reading, newest upload first, without the
   * readings, so a page can pick the exports of one run before loading any.
   * The times are kept in order, so the first and last are the span.
   */
  async seriesSpans(roomId: string, limit = 40): Promise<{ id: string; from: number; to: number; uploadedAt: number }[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT id, uploaded_at, (data->'t'->>0)::float8 AS t0, (data->'t'->>-1)::float8 AS t1 FROM sensor_series WHERE room_id = $1 ORDER BY uploaded_at DESC LIMIT $2`,
      [roomId, limit]
    );
    return rows.filter((r) => r.t0 !== null && r.t1 !== null).map((r) => ({ id: String(r.id), uploadedAt: Number(r.uploaded_at), from: Number(r.t0), to: Number(r.t1) }));
  },
  /** These exports, whole, newest upload first. */
  async seriesByIds(ids: string[]): Promise<SensorSeries[]> {
    if (!ids.length) return [];
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM sensor_series WHERE id = ANY(string_to_array($1, ',')) ORDER BY uploaded_at DESC`, [ids.join(",")]);
    return rows.map((r) => r.data as SensorSeries);
  },
  /**
   * The exports with a reading inside [from, to), wall clock, newest upload
   * first: a run's own exports, however many came after them. A run page
   * that picked from the newest 40 uploads lost a finished run's exports
   * once the next run had uploaded 40.
   */
  async seriesMeeting(roomId: string, from: number, to: number, limit = 6): Promise<SensorSeries[]> {
    const d = await db();
    const { rows } = await d.query(
      `SELECT data FROM sensor_series WHERE room_id = $1 AND (data->'t'->>0)::float8 < $3 AND (data->'t'->>-1)::float8 >= $2 ORDER BY uploaded_at DESC LIMIT $4`,
      [roomId, from, to, limit]
    );
    return rows.map((r) => r.data as SensorSeries);
  },
  async series(id: string): Promise<SensorSeries | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM sensor_series WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as SensorSeries) : null;
  },
  async deleteSeries(id: string) {
    const d = await db();
    await d.query(`DELETE FROM sensor_series WHERE id = $1`, [id]);
  },

  /* scheduled items */
  async eventsForRoom(roomId: string, facilityId: string, fromDate: string): Promise<CalEvent[]> {
    const d = await db();
    // The room's own items only: every room's were read to keep this one's.
    const { rows } = await d.query(`SELECT data FROM events WHERE facility_id = $1 AND date >= $2 AND data->>'roomId' = $3 ORDER BY date ASC`, [facilityId, fromDate, roomId]);
    return rows.map((r) => r.data as CalEvent);
  },

  /* a facility's history (lib/people.ts) */
  async logActivity(a: Activity) {
    const d = await db();
    await d.query(`INSERT INTO activity (id, facility_id, at, data) VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT (id) DO NOTHING`, [a.id, a.facilityId, a.at, j(a)]);
  },
  async activityOf(facilityId: string, limit = 200): Promise<Activity[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM activity WHERE facility_id = $1 ORDER BY at DESC LIMIT $2`, [facilityId, limit]);
    return rows.map((r) => r.data as Activity);
  },

  /* inquiries from the public page */
  async saveInquiry(q: Inquiry) {
    const d = await db();
    await d.query(
      `INSERT INTO inquiries (id, created_at, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`,
      [q.id, q.createdAt, j(q)]
    );
  },
  async inquiries(): Promise<Inquiry[]> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM inquiries ORDER BY created_at DESC LIMIT 200`);
    return rows.map((r) => r.data as Inquiry);
  },
  async inquiry(id: string): Promise<Inquiry | null> {
    const d = await db();
    const { rows } = await d.query(`SELECT data FROM inquiries WHERE id = $1`, [id]);
    return rows.length ? (rows[0].data as Inquiry) : null;
  },
};
