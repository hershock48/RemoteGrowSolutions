/**
 * A sensor platform's export, read into something a chart can draw.
 *
 * Every platform a grower runs (Aroya, Growlink, TrolMaster and the rest)
 * can export its readings as a CSV. Until a facility's platform is connected
 * directly, that file is how its substrate and climate graphs get here: the
 * grower uploads the export and the room page draws it.
 *
 * Exports differ in everything except shape: one time column, then numbers.
 * So this reads tolerantly. It finds the time column by its header or takes
 * the first, and recognizes the columns it can chart by what their headers
 * say. Anything it does not recognize is left out rather than guessed at.
 *
 * Times are kept as wall-clock milliseconds (the clock the export printed,
 * read as if it were UTC), because the room's day is a wall-clock day. A
 * stamp that names its zone (a Z, an offset) or counts seconds from 1970 is
 * a moment, not a clock reading: it is turned into the facility's own clock
 * first, so 11:30Z reads 06:30 in Michigan.
 *
 * What exports do, and how each is read (tests in lib/__tests__/exports.test.ts):
 *   - columns split by ; or a tab, with a decimal comma: "23,5" is 23.5
 *   - a unit in the cell: "24,5 °C", "58.2 %", "78 degF"
 *   - a temperature in Celsius, by its header ("Air Temp (°C)", "Temp_C"),
 *     by its cells, or with no unit at all by its values (under 45 is no
 *     grow room in Fahrenheit): converted to °F, and the chart says so
 *   - "2026-11-14T11:30:00Z", "+00:00", Unix seconds or milliseconds
 *   - "11/14/2026 06:30:00.000", seconds with a fraction, and a zone after it
 *   - "14/11/2026 06:30", when more dates show day first than month first
 *   - a date column and a time column side by side
 *   - a header in quotes with a comma inside it ("Temp, °C") in a ; file
 */

export const SERIES_COLUMNS: Record<string, { label: string; unit: string; kind: "substrate" | "environment"; minSpan: number }> = {
  wc: { label: "Water content", unit: "%", kind: "substrate", minSpan: 5 },
  ec: { label: "Substrate EC", unit: "mS/cm", kind: "substrate", minSpan: 0.5 },
  temp: { label: "Temperature", unit: "°F", kind: "environment", minSpan: 2 },
  rh: { label: "Relative humidity", unit: "%", kind: "environment", minSpan: 5 },
  vpd: { label: "VPD", unit: "kPa", kind: "environment", minSpan: 0.2 },
  co2: { label: "CO₂", unit: "ppm", kind: "environment", minSpan: 100 },
};

const MATCH: [string, RegExp][] = [
  ["wc", /vwc|water\s*content|\bwc\b|moisture/i],
  ["ec", /\bec\b|pore.?ec|bulk.?ec|conductivity/i],
  ["vpd", /vpd/i],
  ["co2", /co2|co₂|carbon/i],
  ["rh", /\brh\b|humid/i],
  ["temp", /temp/i],
];

/**
 * The unit a column came in. temp is "C" when the export was in Celsius (it
 * is stored converted) and "F" when it was not, so the chart never has to
 * judge the column again by its values.
 */
export type Units = { temp?: "C" | "F" };

export type Parsed = { t: number[]; cols: Record<string, (number | null)[]>; kind: "substrate" | "environment"; rows: number; units?: Units; error?: string };

export const MAX_POINTS = 720;

/**
 * The biggest export the form takes, shared by the file box (which refuses a
 * bigger file before it is sent) and the server (which checks again). The
 * hosting refuses a request over about 4.5 MB before the app sees it, and
 * then all a grower got was an error screen.
 */
export const EXPORT_MAX_BYTES = 3 * 1024 * 1024;
/** The paste box, in characters. */
export const PASTE_MAX_CHARS = 2_000_000;

function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === delim && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/* ------------------------------ times ------------------------------ */

const zoneFmt = new Map<string, Intl.DateTimeFormat>();

/** A moment as the wall clock of `timeZone` reads it, in milliseconds read as UTC. */
export function wallClockOf(ms: number, timeZone: string): number {
  let f = zoneFmt.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
    } catch {
      return ms;
    }
    zoneFmt.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) + (ms % 1000);
}

/** Date.UTC, or null when the fields do not make a real date (no 14th month rolling into next year). */
function utc(y: number, mo: number, d: number, h: number, mi: number, s: number): number | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi, s);
  return new Date(ms).getUTCDate() === d ? ms : null;
}

const hour12 = (h: number, ap?: string) => {
  const a = ap?.toUpperCase();
  if (a === "PM" && h < 12) return h + 12;
  if (a === "AM" && h === 12) return 0;
  return h;
};

/*
 * The clock after the date, then whatever the platform wrote after it:
 * seconds with a fraction (06:30:00.000), AM or PM, and a zone (Z, UTC, GMT,
 * +05:30, -0500, UTC+01:00). Anything after that ("[UTC]", "EST",
 * "America/Detroit") is left unread, as it always was. AM, PM and the zone
 * must end at a word's edge, so "America" is not read as AM.
 */
const CLOCK = String.raw`(?:T|,?\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,]\d+)?\s*(?:(AM|PM)\b)?\s*(?:(Z|(?:UTC|GMT)?[+-]\d{2}(?::?\d{2})?|UTC|GMT)\b)?`;
/** 2026-11-14 06:30: year first. */
const YMD = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${CLOCK}`, "i");
/** 11/14/2026 06:30, or 14/11/2026 06:30 in a day-first file. */
const DMY = new RegExp(String.raw`^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})${CLOCK}`, "i");

/**
 * One time cell as wall-clock milliseconds, or null. `timeZone` is the
 * facility's: a stamp that names a zone, or counts from 1970, is moved onto
 * its clock. Without one, such a stamp is read as the clock it prints.
 * `dayFirst` reads 14/11/2026 as the 14th of November.
 */
export function parseWallTime(s: string, timeZone?: string, dayFirst = false): number | null {
  const v = s.trim();
  const moment = (ms: number) => (timeZone ? wallClockOf(ms, timeZone) : ms);
  let m = YMD.exec(v);
  let at: number | null = null;
  if (m) at = utc(+m[1], +m[2], +m[3], hour12(+m[4], m[7]), +m[5], +(m[6] ?? 0));
  else if ((m = DMY.exec(v))) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    const [mo, d] = dayFirst ? [+m[2], +m[1]] : [+m[1], +m[2]];
    at = utc(y, mo, d, hour12(+m[4], m[7]), +m[5], +(m[6] ?? 0));
  }
  if (m) {
    if (at === null || !m[8]) return at;
    const z = m[8].toUpperCase().replace(/^(UTC|GMT)(?=[+-])/, "");
    if (z === "Z" || z === "UTC" || z === "GMT") return moment(at);
    const sign = z[0] === "-" ? -1 : 1;
    const hh = +z.slice(1, 3);
    const mm = +(z.slice(3).replace(":", "") || 0);
    return moment(at - sign * (hh * 60 + mm) * 60_000);
  }
  if (/^\d{10}(\.\d+)?$/.test(v)) return moment(Math.round(+v * 1000));
  if (/^\d{13}$/.test(v)) return moment(+v);
  return null;
}

/**
 * Whether a file's dates are day first (14/11/2026). Every date with a field
 * over 12 is a vote, 14/11 for day first and 11/14 for month first, and the
 * file goes with the most votes, so one stray row is dropped as impossible
 * instead of turning the whole file. With no vote at all (no day past the
 * 12th), the order that keeps the dates closer together: in a run of
 * readings, 01/11 to 03/11 is three days in November, not three months.
 */
function readsDayFirst(stamps: string[]): boolean {
  let day = 0;
  let month = 0;
  const dates: [number, number, number][] = [];
  for (const s of stamps) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s.trim());
    if (!m) continue;
    const a = +m[1];
    const b = +m[2];
    if (a > 12 && b <= 12) day++;
    else if (b > 12 && a <= 12) month++;
    dates.push([a, b, +m[3] < 100 ? 2000 + +m[3] : +m[3]]);
  }
  if (day || month) return day > month;
  const span = (first: "day" | "month") => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const [a, b, y] of dates) {
      const t = first === "day" ? Date.UTC(y, b - 1, a) : Date.UTC(y, a - 1, b);
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    return hi - lo;
  };
  return dates.length > 1 && span("day") < span("month");
}

/* ------------------------------ numbers and units ------------------------------ */

/**
 * One cell as a number, or null when it is not one. "N/A", "null", "--" and
 * an empty cell are gaps: they were being stripped to nothing and read as 0,
 * which drew a spike to zero at every gap. A unit after the number ("24,5
 * °C", "24,5 ° C", "78 degF") is dropped first: everything after the last
 * digit. A decimal comma ("23,5", in files that separate columns with ; or a
 * tab) is a decimal, not 235.
 */
export function cellNumber(raw: string, delim = ","): number | null {
  let t = raw.trim().replace(/(\d)\D*$/, "$1");
  if (delim !== "," && /^[-+]?\d+,\d+$/.test(t)) t = t.replace(",", ".");
  const cleaned = t.replace(/[^0-9.+\-eE]/g, "");
  if (!/\d/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const CELSIUS = /°\s*C\b|℃|\(\s*C\s*\)|\bdeg\.?\s*C\b|_C$|\bcelsius\b/i;
const FAHRENHEIT = /°\s*F\b|℉|\(\s*F\s*\)|\bdeg\.?\s*F\b|_F$|\bfahrenheit\b/i;

/**
 * Whether a temperature column is Celsius: its header says so, its cells do,
 * or it names no unit anywhere and its middle value is under 45, which no
 * grow room reads in Fahrenheit. Also used on exports stored before this
 * check existed (components/SeriesCharts.tsx).
 */
export function isCelsius(header: string, cells: string[], values: (number | null)[]): boolean {
  if (CELSIUS.test(header)) return true;
  if (FAHRENHEIT.test(header)) return false;
  const sample = cells.filter((c) => c.trim()).slice(0, 20).join(" ");
  if (CELSIUS.test(sample)) return true;
  if (FAHRENHEIT.test(sample)) return false;
  const nums = values.filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
  return nums.length > 0 && nums[Math.floor(nums.length / 2)] < 45;
}

export const toF = (c: number) => Math.round((c * 1.8 + 32) * 100) / 100;

/** The columns of one kind. One export often carries both, and each belongs under its own heading. */
export function colsOfKind(cols: Record<string, (number | null)[]>, kind: "substrate" | "environment"): Record<string, (number | null)[]> {
  return Object.fromEntries(Object.entries(cols).filter(([k]) => SERIES_COLUMNS[k]?.kind === kind));
}

/* ------------------------------ the file ------------------------------ */

/** The time column, or a date column and a time column to read together. */
function timeColumns(header: string[]): [number, number] {
  const stamp = header.findIndex((h) => /stamp|date.?time|time.?date/i.test(h));
  if (stamp >= 0) return [stamp, -1];
  const date = header.findIndex((h) => /\bdate\b/i.test(h) && !/time/i.test(h));
  const time = header.findIndex((h) => /\btime\b|\bclock\b/i.test(h) && !/date/i.test(h));
  if (date >= 0 && time >= 0) return [date, time];
  const any = header.findIndex((h) => /time|date|stamp/i.test(h));
  return [any >= 0 ? any : 0, -1];
}

/**
 * Keep at most MAX_POINTS rows by buckets of time: in each, the first and
 * last row and the row with each column's lowest and highest reading. A
 * ten-minute excursion in a week of minutes is a bucket's highest row, so it
 * is kept; keeping one row in n dropped a quarter of them.
 */
function thinRows<T extends { t: number; v: (number | null)[] }>(rows: T[], columns: number): T[] {
  if (rows.length <= MAX_POINTS) return rows;
  const buckets = Math.max(1, Math.floor(MAX_POINTS / (2 + 2 * columns)));
  const t0 = rows[0].t;
  const w = (rows[rows.length - 1].t - t0) / buckets || 1;
  const keep = new Set<number>();
  let i = 0;
  while (i < rows.length) {
    const b = Math.min(buckets - 1, Math.floor((rows[i].t - t0) / w));
    let j = i;
    while (j < rows.length && Math.min(buckets - 1, Math.floor((rows[j].t - t0) / w)) === b) j++;
    keep.add(i);
    keep.add(j - 1);
    for (let c = 0; c < columns; c++) {
      let lo = -1;
      let hi = -1;
      for (let k = i; k < j; k++) {
        const y = rows[k].v[c];
        if (typeof y !== "number") continue;
        if (lo < 0 || y < (rows[lo].v[c] as number)) lo = k;
        if (hi < 0 || y > (rows[hi].v[c] as number)) hi = k;
      }
      if (lo >= 0) keep.add(lo);
      if (hi >= 0) keep.add(hi);
    }
    i = j;
  }
  return [...keep].sort((a, b) => a - b).map((k) => rows[k]);
}

/**
 * Read an export. `timeZone` is the facility's, for stamps that carry a zone
 * or count from 1970; without it they are read as the clock they print.
 */
export function parseSensorCsv(text: string, timeZone?: string): Parsed {
  const fail = (error: string): Parsed => ({ t: [], cols: {}, kind: "substrate", rows: 0, error });
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 3) return fail("That file has no rows to draw.");
  // Counted outside quotes, so a quoted "Temp, °C" in a ; file is one column.
  const delim = [";", "\t", ","].sort((a, b) => splitLine(lines[0], b).length - splitLine(lines[0], a).length)[0];
  const header = splitLine(lines[0], delim);
  const [timeCol, clockCol] = timeColumns(header);

  const picked: [string, number][] = [];
  header.forEach((h, i) => {
    if (i === timeCol || i === clockCol) return;
    // A substrate, leaf or water temperature is not the room's temperature;
    // leave it out, so "Air Temp" is the one drawn.
    if (/temp/i.test(h) && /substrate|soil|root|media|slab|leaf|water|tank|reservoir|solution|nutrient/i.test(h)) return;
    const hit = MATCH.find(([, re]) => re.test(h));
    if (hit && !picked.some(([k]) => k === hit[0])) picked.push([hit[0], i]);
  });
  if (!picked.length) return fail("None of the columns look like water content, EC, temperature, humidity, VPD or CO₂.");

  const body = lines.slice(1).map((line) => splitLine(line, delim));
  const stampOf = (cells: string[]) => (clockCol >= 0 ? `${cells[timeCol] ?? ""} ${cells[clockCol] ?? ""}` : (cells[timeCol] ?? ""));
  const stamps = body.map(stampOf);
  const dayFirst = readsDayFirst(stamps);

  const rows: { t: number; v: (number | null)[] }[] = [];
  const raw: string[][] = picked.map(() => []);
  for (const [r, cells] of body.entries()) {
    const t = parseWallTime(stamps[r], timeZone, dayFirst);
    if (t === null) continue;
    rows.push({ t, v: picked.map(([, i]) => cellNumber(cells[i] ?? "", delim)) });
    picked.forEach(([, i], j) => raw[j].length < 20 && raw[j].push(cells[i] ?? ""));
  }
  if (rows.length < 2) return fail("The time column could not be read. It needs a date and a time on every row.");
  rows.sort((a, b) => a.t - b.t);

  // A temperature in Celsius is stored in Fahrenheit, like every target. The
  // unit it came in is kept either way: a °F header over a cold room's 40s
  // stays Fahrenheit on the chart too.
  let units: Units | undefined;
  const tj = picked.findIndex(([k]) => k === "temp");
  if (tj >= 0) {
    units = { temp: isCelsius(header[picked[tj][1]], raw[tj], rows.map((r) => r.v[tj])) ? "C" : "F" };
    if (units.temp === "C") for (const r of rows) if (typeof r.v[tj] === "number") r.v[tj] = toF(r.v[tj] as number);
  }

  const kept = thinRows(rows, picked.length);
  const cols: Record<string, (number | null)[]> = {};
  picked.forEach(([k], j) => (cols[k] = kept.map((r) => r.v[j])));
  const kind = picked.some(([k]) => SERIES_COLUMNS[k].kind === "substrate") ? "substrate" : "environment";
  return { t: kept.map((r) => r.t), cols, kind, rows: rows.length, ...(units ? { units } : {}) };
}

/** A wall-clock moment as a flower day with a fraction, given the flip date. */
export const flowerDayOf = (wallMs: number, flipDate: string): number => (wallMs - Date.parse(`${flipDate}T00:00:00Z`)) / 86_400_000 + 1;
