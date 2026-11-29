import type { Checkin, Cycle, Room, ZoneRead } from "./types";
import { slugify } from "./forms";

/**
 * A run's entries as a plain CSV, for the facility's own records and its own
 * spreadsheet (CO12). One row per entry, oldest first, one column per
 * reading, every runoff read by zone that the run holds, then what was
 * written and the addresses of the files. Days are the facility's calendar
 * days; the time an entry was saved is on the facility's clock.
 *
 * It opens in Excel as UTF-8 (the byte order mark), and a cell of text that
 * a spreadsheet would run as a formula (= + - @ at the start) is kept as
 * text with a leading apostrophe.
 */

type Row = { day: number; c: Checkin };
type Value = string | number | undefined | null;

const FORMULA = /^[=+\-@\t\r]/;

/** One cell. Numbers as they are; text quoted when it holds a comma, a quote or a line break. */
export function csvCell(v: Value): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  const s = FORMULA.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const round = (v: number | undefined, digits = 2) => (v === undefined ? undefined : Math.round(v * 10 ** digits) / 10 ** digits);

/** "2026-11-24 14:05" on the facility's clock. */
function stamp(ms: number, timeZone: string): string {
  try {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms);
    const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
    return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}`;
  } catch {
    return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }
}

const READINGS: [string, (c: Checkin) => Value][] = [
  ["Temp °F", (c) => c.tempF],
  ["RH %", (c) => c.rh],
  ["CO2 ppm", (c) => c.co2],
  ["PPFD", (c) => c.ppfd],
  ["Feed EC", (c) => c.feedEc],
  ["Feed pH", (c) => c.feedPh],
  ["Shot min", (c) => c.shotMin],
  ["Shots a day", (c) => c.shotsPerDay],
  ["Daily feed mL", (c) => round(c.feedMl, 0)],
  ["Runoff EC", (c) => round(c.runoffEc)],
  ["Runoff pH", (c) => round(c.runoffPh)],
  ["Runoff mL", (c) => round(c.runoffMl, 0)],
  ["Runoff %", (c) => round(c.runoffPct, 1)],
  ["Substrate WC %", (c) => c.substrateWc],
  ["Substrate EC", (c) => c.substrateEc],
  ["Dryback %", (c) => c.dryback],
];

type Slot = Pick<ZoneRead, "zone" | "source" | "n">;
const slotKey = (z: Slot) => `${z.zone}|${z.source}|${z.n}`;
const slotName = (z: Slot) => `Zone ${z.zone} ${z.source === "row" ? "whole row" : `plant ${z.n === 1 ? "A" : "B"}`}`;

export function runCsv({ rows, timezone }: { room: Room; cycle: Cycle; rows: Row[]; timezone: string }): string {
  // Only the zone reads this run holds, in zone order: plant A, plant B, whole row.
  const slots = new Map<string, Slot>();
  for (const { c } of rows) for (const z of c.zones ?? []) slots.set(slotKey(z), { zone: z.zone, source: z.source, n: z.n });
  const order = [...slots.values()].sort((a, b) => a.zone - b.zone || (a.source === "row" ? 3 : a.n) - (b.source === "row" ? 3 : b.n));

  const head = ["Day", "Flower day", "Entered", "Entered by", ...READINGS.map(([name]) => name), ...order.flatMap((z) => ["EC", "pH", "mL"].map((m) => `${slotName(z)} ${m}`)), "Observations", "Canopy photo", "Canopy video", "Runoff sheet photo"];
  const lines = [head.map(csvCell).join(",")];
  for (const { day, c } of [...rows].sort((a, b) => a.c.day.localeCompare(b.c.day) || a.c.at - b.c.at)) {
    const byKey = new Map((c.zones ?? []).map((z) => [slotKey(z), z]));
    const cells: Value[] = [
      c.day,
      day,
      stamp(c.at, timezone),
      c.submittedBy === "rgs" ? "consultant" : "grower",
      ...READINGS.map(([, read]) => read(c)),
      ...order.flatMap((z) => {
        const r = byKey.get(slotKey(z));
        return [r?.ec, r?.ph, r?.ml];
      }),
      c.observations,
      c.photoUrl,
      c.videoUrl,
      c.sheetUrl,
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  return `﻿${lines.join("\r\n")}`;
}

/** "flower-01-gelato-41-2026-11-23.csv": the room, the run and its flip, safe as a file name anywhere. */
export function csvName(room: Room, cycle: Cycle): string {
  return `${[slugify(room.name), slugify(cycle.genetic || "run")].filter(Boolean).join("-") || "run"}-${cycle.flipDate}.csv`;
}
