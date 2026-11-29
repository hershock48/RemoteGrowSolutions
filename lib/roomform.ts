import type { Phase, Room, Schedule, TargetChange, Targets } from "./types";
import { fmtShortDate, todayIn } from "./dates";
import { num, int, str } from "./forms";
import { readsSame } from "./keeptyped";
import { parseHHMM } from "./schedule";
import { DEFAULT_TARGETS, TARGET_FIELDS, type TargetDef } from "./site";

/**
 * The room form's rules, apart from React and the server so they can be
 * tested: what every box shows when the form is drawn, how the setpoints and
 * the schedule are read back and when they are refused, what a save changed
 * in the targets, and what somebody else changed while a form was open.
 *
 * A refusal is a code the form turns into a sentence beside the box it is
 * about (`message`). Nothing typed is lost to one: the form keeps a copy
 * (components/KeepTyped) and puts it back.
 */

/** Every box the room form posts, as the form draws it for this room (or for a new one). */
export function formValues(room?: Room): Record<string, string> {
  const s = (v: string | number | undefined | null) => (v === undefined || v === null ? "" : String(v));
  const t = room?.targets;
  const sc = room?.schedule;
  const out: Record<string, string> = {
    name: s(room?.name),
    kind: room?.kind ?? "flower",
    fixtureModel: s(room?.fixtureModel),
    fixtureCount: s(room?.fixtureCount),
    canopySqft: s(room?.canopySqft),
    plantsPerLight: s(room?.plantsPerLight),
    substrate: room?.substrate ?? "Coco",
    containerGal: s(room?.containerGal),
    benches: s(room?.benches),
    feedZones: s(room?.feedZones),
    emittersPerPlant: s(room ? room.emittersPerPlant : 2),
    emitterGph: s(room ? room.emitterGph : 0.5),
    vegDays: s(room ? room.vegDays : 21),
    flowerDays: s(room ? room.flowerDays : 63),
    sensorPlatform: s(room?.sensorPlatform),
    controller: s(room?.controller),
    hvac: s(room?.hvac),
    dehu: s(room?.dehu),
    genetics: s(room?.genetics),
    lightsOn: s(sc?.lightsOn),
    lightsOff: s(sc?.lightsOff),
  };
  for (const p of ["p1", "p2"] as const) {
    const ph = sc?.[p];
    out[`${p}Start`] = s(ph?.start);
    out[`${p}Shots`] = s(ph?.shots);
    out[`${p}ShotMin`] = s(ph?.shotMin);
    out[`${p}Every`] = s(ph?.everyMin);
  }
  for (const d of TARGET_FIELDS) {
    const v = t?.[d.key] ?? (d.required ? DEFAULT_TARGETS[d.key as keyof typeof DEFAULT_TARGETS] : undefined);
    if (d.boxes.length === 2) {
      const r = v as [number, number] | undefined;
      out[d.boxes[0]] = s(r?.[0]);
      out[d.boxes[1]] = s(r?.[1]);
    } else out[d.boxes[0]] = s(v as number | undefined);
  }
  if (room) out.archived = room.archivedAt ? "yes" : "";
  return out;
}

/** What the browser posted for each box the form draws. An unticked box posts nothing, which reads as "". */
export function postedValues(fd: FormData, like: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(like).map((k) => [k, str(fd, k, 400)]));
}

/* ------------------------------ the parts of the form ------------------------------ */

export type Part = { id: string; label: string; boxes: string[] };

const one = (id: string, label: string): Part => ({ id, label, boxes: [id] });

/** The form in the parts a person thinks in, so "what changed" can be said in their words. */
export const PARTS: readonly Part[] = [
  one("name", "Room name"),
  one("kind", "Kind"),
  one("fixtureModel", "Fixture model"),
  one("fixtureCount", "Fixtures"),
  one("canopySqft", "Canopy, sq ft"),
  one("plantsPerLight", "Plants per light"),
  one("substrate", "Substrate"),
  one("containerGal", "Container volume, gallons"),
  one("benches", "Benches or rows"),
  one("feedZones", "Feed zones"),
  one("emittersPerPlant", "Drippers per plant"),
  one("emitterGph", "Dripper size, GPH"),
  one("vegDays", "Veg duration, days"),
  one("flowerDays", "Flower duration, days"),
  one("sensorPlatform", "Sensor platform"),
  one("controller", "Irrigation controller"),
  one("hvac", "HVAC"),
  one("dehu", "Dehumidification"),
  one("genetics", "Genetics usually run here"),
  { id: "lights", label: "Lights on and off", boxes: ["lightsOn", "lightsOff"] },
  { id: "p1", label: "P1", boxes: ["p1Start", "p1Shots", "p1ShotMin", "p1Every"] },
  { id: "p2", label: "P2", boxes: ["p2Start", "p2Shots", "p2ShotMin", "p2Every"] },
  ...TARGET_FIELDS.map((d) => ({ id: d.key, label: d.short, boxes: [...d.boxes] })),
  one("archived", "Archived"),
];

export const partById = (id: string) => PARTS.find((p) => p.id === id);

// Two values of a box are the same as KeepTyped reads them (the same text,
// or the same number), so the parts named here and the boxes the form keeps
// agree on what this person typed.
const changedParts = (a: Record<string, string>, b: Record<string, string>) => PARTS.filter((p) => p.boxes.some((k) => k in a && k in b && !readsSame(a[k], b[k]))).map((p) => p.id);

/**
 * A form drawn before somebody else's save. `drawn` is the room as the form
 * showed it, `stored` the room as it is now, `posted` what the person sent.
 * taken: parts only the other person changed (the form shows theirs).
 * both: parts both changed. The form keeps what this person typed and shows
 * the other save's values in the boxes this person left alone (KeepTyped
 * typedOnly puts back typed boxes only), and the page says what the other
 * person set.
 */
export function staleParts(drawn: Record<string, string>, stored: Record<string, string>, posted: Record<string, string>): { taken: string[]; both: string[] } {
  const theirs = changedParts(drawn, stored);
  const mine = new Set(changedParts(drawn, posted));
  return { taken: theirs.filter((p) => !mine.has(p)), both: theirs.filter((p) => mine.has(p)) };
}

/** A part as it reads now, for the sentence that says what changed: "07:00 to 19:00", "74 to 79 °F", "blank". */
export function describePart(id: string, v: Record<string, string>): string {
  const part = partById(id);
  if (!part) return "";
  const d = TARGET_FIELDS.find((x) => x.key === id);
  if (d) {
    const [lo, hi] = d.boxes.map((k) => v[k] ?? "");
    if (d.boxes.length === 1) return lo ? `${lo} ${d.unit}` : "no ceiling";
    return lo || hi ? `${lo || "?"} to ${hi || "?"} ${d.unit}` : "no target";
  }
  if (id === "lights") return v.lightsOn || v.lightsOff ? `${v.lightsOn || "?"} to ${v.lightsOff || "?"}` : "not set";
  if (id === "p1" || id === "p2") {
    const [start, shots, len, every] = part.boxes.map((k) => v[k] ?? "");
    if (!start && !shots && !len) return "not set";
    return `${start || "?"}, ${shots || "?"} shot${shots === "1" ? "" : "s"} of ${len || "?"} min${every && shots !== "1" ? `, ${every} min apart` : ""}`;
  }
  if (id === "archived") return v.archived === "yes" ? "yes" : "no";
  if (id === "kind") return KIND_WORDS[v.kind] ?? v.kind;
  return v[id] ? v[id] : "blank";
}

const KIND_WORDS: Record<string, string> = { flower: "flower", veg: "veg", mom: "mother", clone: "clone" };

/* ------------------------------ reading it back ------------------------------ */

export type Refusal = { err: string; at: string };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The setpoints from the form. Half a pair is refused (it used to save as
 * nothing, under "Saved."), and so is a number outside what the reading can
 * be. A pair typed high first is turned round.
 */
export function readTargets(fd: FormData): { targets: Targets } | Refusal {
  const out: Partial<Targets> = {};
  for (const d of TARGET_FIELDS) {
    const vals = d.boxes.map((k) => num(fd, k));
    const where = `t-${d.key}`;
    if (vals.some((v) => v !== undefined && (Number.isNaN(v) || v < d.min || v > d.max))) return { err: `range-${d.key}`, at: where };
    if (d.boxes.length === 1) {
      if (vals[0] !== undefined) out.runoffEcMax = vals[0];
      continue;
    }
    const [a, b] = vals;
    if (a === undefined && b === undefined) {
      if (d.required) return { err: `pair-${d.key}`, at: where };
      continue;
    }
    if (a === undefined || b === undefined) return { err: `pair-${d.key}`, at: where };
    (out as Record<string, [number, number]>)[d.key] = [Math.min(a, b), Math.max(a, b)];
  }
  return { targets: out as Targets };
}

/**
 * The lighting and irrigation schedule. Any of it typed needs both light
 * times, and a phase that is begun needs its first shot, its shots and its
 * shot length: a P1 with no shot length used to vanish on save.
 */
export function readSchedule(fd: FormData): { schedule: Schedule | undefined } | Refusal {
  const lightsOn = str(fd, "lightsOn", 5);
  const lightsOff = str(fd, "lightsOff", 5);
  const box = (p: string, k: string) => str(fd, `${p}${k}`, 8);
  const begun = (p: string) => ["Start", "Shots", "ShotMin", "Every"].some((k) => box(p, k) !== "");
  const typed = !!lightsOn || !!lightsOff || begun("p1") || begun("p2");
  if (!typed) return { schedule: undefined };
  if (parseHHMM(lightsOn) === null || parseHHMM(lightsOff) === null || lightsOn === lightsOff) return { err: "lights", at: "schedule" };
  const phase = (p: "p1" | "p2"): Phase | undefined | "bad" => {
    if (!begun(p)) return undefined;
    const start = box(p, "Start");
    const shots = int(fd, `${p}Shots`);
    const shotMin = num(fd, `${p}ShotMin`);
    const everyMin = num(fd, `${p}Every`);
    const ok = (n: number | undefined, lo: number, hi: number) => n !== undefined && Number.isFinite(n) && n >= lo && n <= hi;
    if (parseHHMM(start) === null || !ok(shots, 1, 60) || !ok(shotMin, 0.01, 120) || (everyMin !== undefined && !ok(everyMin, 0, 720))) return "bad";
    return { start, shots: shots!, shotMin: shotMin!, everyMin: everyMin ?? 0 };
  };
  const p1 = phase("p1");
  if (p1 === "bad") return { err: "phase-p1", at: "phase-p1" };
  const p2 = phase("p2");
  if (p2 === "bad") return { err: "phase-p2", at: "phase-p2" };
  return { schedule: { lightsOn, lightsOff, p1, p2 } };
}

/** The room's own numbers. A box left empty takes the value a new room starts with. */
export const NUMBER_BOXES = [
  { k: "fixtureCount", name: "Fixtures", whole: true, min: 0, empty: 0 },
  { k: "canopySqft", name: "Canopy", whole: false, min: 0, empty: 0 },
  { k: "containerGal", name: "Container volume", whole: false, min: 0, empty: 0 },
  { k: "plantsPerLight", name: "Plants per light", whole: false, min: 0, empty: 0 },
  { k: "emittersPerPlant", name: "Drippers per plant", whole: false, min: 0, empty: 0 },
  { k: "emitterGph", name: "Dripper size", whole: false, min: 0, empty: 0 },
  { k: "vegDays", name: "Veg duration", whole: true, min: 0, empty: 0 },
  { k: "flowerDays", name: "Flower duration", whole: true, min: 1, empty: 63 },
] as const;

export type RoomNumbers = Record<(typeof NUMBER_BOXES)[number]["k"], number>;

export function readNumbers(fd: FormData): { numbers: RoomNumbers } | Refusal {
  const out = {} as RoomNumbers;
  for (const b of NUMBER_BOXES) {
    const v = b.whole ? int(fd, b.k) : num(fd, b.k);
    if (v !== undefined && (Number.isNaN(v) || v < b.min)) return { err: `number-${b.k}`, at: `f-${b.k}` };
    out[b.k] = v ?? b.empty;
  }
  return { numbers: out };
}

/** The sentence for a refusal code, or undefined for a code this form does not know. */
export function message(err: string | undefined): string | undefined {
  if (!err) return undefined;
  if (err === "name") return "A room needs a name. Nothing was saved.";
  if (err === "kind") return "Choose what kind of room this is. Nothing was saved.";
  if (err === "lights") return "A schedule needs both a lights on and a lights off time, and they cannot be the same. Nothing was saved.";
  const phase = /^phase-(p[12])$/.exec(err);
  if (phase) return `${phase[1].toUpperCase()} needs a first shot time, a number of shots from 1 to 60 and a shot length. Fill them in, or clear all four boxes. Nothing was saved.`;
  const number = /^number-(\w+)$/.exec(err);
  if (number) {
    const b = NUMBER_BOXES.find((x) => x.k === number[1]);
    if (b) return `${b.name} takes ${b.whole ? "a whole number" : "a number"} of ${b.min} or more. Nothing was saved.`;
  }
  const t = /^(pair|range)-(\w+)$/.exec(err);
  const d = t ? TARGET_FIELDS.find((x) => x.key === t[2]) : undefined;
  if (t && d) {
    if (t[1] === "pair") return d.required ? `Give ${d.name} both a low and a high. Nothing was saved.` : `Give ${d.name} both a low and a high, or clear both. Nothing was saved.`;
    return `${cap(d.name)} takes ${d.boxes.length === 2 ? "numbers" : "a number"} from ${d.min} to ${d.max} ${d.unit}. Nothing was saved.`;
  }
  return undefined;
}

/** The boxes a refusal code is about, so the form can mark them. */
export function boxesFor(err: string | undefined): string[] {
  if (!err) return [];
  if (err === "name" || err === "kind") return [err];
  if (err === "lights") return ["lightsOn", "lightsOff"];
  const phase = /^phase-(p[12])$/.exec(err);
  if (phase) return partById(phase[1])!.boxes;
  const number = /^number-(\w+)$/.exec(err);
  if (number) return [number[1]];
  const t = /^(?:pair|range)-(\w+)$/.exec(err);
  return t ? (TARGET_FIELDS.find((x) => x.key === t[1])?.boxes.slice() ?? []) : [];
}

/* ------------------------------ what a save changed ------------------------------ */

/** "the grower" or "the consultant", as a sentence names who saved. */
export const whoSaved = (by: "client" | "rgs" | undefined) => (by === "rgs" ? "the consultant" : by === "client" ? "the grower" : "");

/**
 * "Targets changed by the grower on Nov 28", in the facility's own days. A
 * save that also changed the kind or the archive box reads "Changed by".
 */
export function changeLine(c: TargetChange, timeZone: string, today: string): string {
  return `${c.other?.length ? "Changed" : "Targets changed"} by ${whoSaved(c.by)} on ${fmtShortDate(todayIn(timeZone, new Date(c.at)), today)}`;
}

/** What one save changed, as the room lists it after its line. */
export const changeWords = (c: TargetChange) => [...c.what, ...(c.other ?? [])].join("; ");

/**
 * What a save changed besides the targets, in words. A room switched to veg
 * leaves the missed-entry rule and the home counts, and an archived room
 * leaves the dashboard, so both silence flags the way a wider target does.
 */
export function roomChanges(before: Room, kind: string, archived: boolean): string[] {
  const out: string[] = [];
  if (kind !== before.kind) out.push(`Kind ${KIND_WORDS[kind] ?? kind} (was ${KIND_WORDS[before.kind] ?? before.kind})`);
  if (archived !== !!before.archivedAt) out.push(archived ? "Archived" : "No longer archived");
  return out;
}

const fmtRange = (v: Targets[keyof Targets] | undefined) => (v === undefined ? "" : Array.isArray(v) ? `${v[0]} to ${v[1]}` : String(v));

/** The targets a save changed, in words: "Runoff EC ceiling 5 mS/cm (was 4)". Empty when it changed none. */
export function targetChanges(before: Targets, after: Targets): string[] {
  const out: string[] = [];
  for (const d of TARGET_FIELDS) {
    const a = fmtRange(before[d.key]);
    const b = fmtRange(after[d.key]);
    if (a === b) continue;
    if (!a) out.push(`${d.short} ${b} ${d.unit} (new)`);
    else if (!b) out.push(`${d.short} removed (was ${a} ${d.unit})`);
    else out.push(`${d.short} ${b} ${d.unit} (was ${a})`);
  }
  return out;
}
