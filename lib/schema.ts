/**
 * The tables, as one idempotent script. Shared by the store and the seed so
 * the two can never disagree about a column. Every record is a jsonb
 * document beside the few columns a range query needs; lib/types.ts is the
 * real schema.
 */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS facilities (id text PRIMARY KEY, slug text UNIQUE NOT NULL, created_at bigint NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS rooms (id text PRIMARY KEY, facility_id text NOT NULL, created_at bigint NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS cycles (id text PRIMARY KEY, facility_id text NOT NULL, room_id text NOT NULL, status text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS checkins (id text PRIMARY KEY, facility_id text NOT NULL, room_id text NOT NULL, day text NOT NULL, at bigint NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS events (id text PRIMARY KEY, facility_id text NOT NULL, date text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS call_notes (id text PRIMARY KEY, facility_id text NOT NULL, week_of text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS reports (id text PRIMARY KEY, facility_id text NOT NULL, week_of text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS inquiries (id text PRIMARY KEY, created_at bigint NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS task_ticks (id text PRIMARY KEY, facility_id text NOT NULL, room_id text NOT NULL, period text NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS sensor_series (id text PRIMARY KEY, facility_id text NOT NULL, room_id text NOT NULL, uploaded_at bigint NOT NULL, data jsonb NOT NULL);
-- A facility's history (lib/people.ts): who did what, newest read first.
CREATE TABLE IF NOT EXISTS activity (id text PRIMARY KEY, facility_id text NOT NULL, at bigint NOT NULL, data jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS activity_facility_at ON activity (facility_id, at DESC);
-- One row per form token already used (lib/once.ts), kept a day.
CREATE TABLE IF NOT EXISTS once_tokens (token text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS checkins_room_at ON checkins (room_id, at DESC);
CREATE INDEX IF NOT EXISTS checkins_facility_day ON checkins (facility_id, day);
CREATE INDEX IF NOT EXISTS events_facility_date ON events (facility_id, date);
-- Each serves a read that a page makes by date range or newest first. Plain
-- indexes only: a UNIQUE one fails on any duplicate already stored and takes
-- this whole script down with it.
CREATE INDEX IF NOT EXISTS checkins_room_day ON checkins (room_id, day DESC, at DESC);
CREATE INDEX IF NOT EXISTS events_open ON events (facility_id, date) WHERE data->>'doneAt' IS NULL;
CREATE INDEX IF NOT EXISTS task_ticks_facility_period ON task_ticks (facility_id, period);
CREATE INDEX IF NOT EXISTS sensor_series_facility_at ON sensor_series (facility_id, uploaded_at);
CREATE INDEX IF NOT EXISTS sensor_series_room_at ON sensor_series (room_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS reports_facility_week ON reports (facility_id, week_of);
CREATE INDEX IF NOT EXISTS call_notes_facility_week ON call_notes (facility_id, week_of);
`;

/** The local development store, so the seed and the server open the same one. */
export const DEV_DATA_DIR = ".data/rgs";
