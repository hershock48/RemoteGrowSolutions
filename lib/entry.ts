/**
 * The day's entry form, the parts with no browser and no database in them so
 * they can be tested: how a typed reading is read, how many places it keeps,
 * the checks that catch a slip before it is saved, which photos the site
 * takes, and the sentence for each refusal. The form (components/CheckinForm)
 * and the action (saveCheckin) both read from here, so they never disagree.
 *
 * READINGS ARE TYPED AS TEXT. A number box in Chrome drops a comma as it is
 * typed, so a feed EC of "1,8" became 18 and saved; a phone set to a comma
 * locale left the box empty instead, which removed the reading. Typed as text,
 * "1,8" reaches this file whole and is read as 1.8.
 */

import type { ZoneRead } from "./types";

/** What a typed reading turned out to be. `value` is undefined for an empty box. */
export type Read = { value?: number; problem?: "nan" | "ambiguous" };

/**
 * A typed reading. A point is a decimal point. One comma with no point is a
 * decimal comma ("1,8" is 1.8), except where it reads just as well as a
 * thousands comma ("1,800" could be 1800 or 1.8): that is refused rather than
 * guessed. Commas that can only be thousands ("1,800.5", "12,345,678") are
 * dropped. Anything else is not a number.
 */
export function readNumber(raw: string): Read {
  const s = raw.trim();
  if (s === "") return {};
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return { value: Number(s) };
  const comma = /^([+-]?)(\d*),(\d+)$/.exec(s);
  if (comma) {
    const [, sign, whole, frac] = comma;
    if (frac.length === 3 && whole.length >= 1 && whole.length <= 3 && whole[0] !== "0") return { problem: "ambiguous" };
    return { value: Number(`${sign}${whole || "0"}.${frac}`) };
  }
  if (/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(s) || /^[+-]?\d{1,3}(,\d{3}){2,}$/.test(s)) return { value: Number(s.replace(/,/g, "")) };
  return { problem: "nan" };
}

export const roundTo = (n: number, places: number): number => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

/** The limits of one box: what it is called, what it can hold, how many places it keeps. */
export type Limits = { label: string; unit?: string; min: number; max: number; places: number };

/**
 * The three runoff reads typed for every plant and row, as the form shows
 * them. One more place than a meter usually shows, so 2.345 or 152.5 is never
 * refused; the server rounds to these.
 */
export const ZONE_PARTS = [
  { k: "ec", label: "EC", unit: "mS/cm", min: 0, max: 30, places: 3 },
  { k: "ph", label: "pH", min: 0, max: 14, places: 3 },
  { k: "ml", label: "mL", min: 0, max: 200000, places: 1 },
] as const satisfies readonly (Limits & { k: string })[];

/** The read slots of a zone: two plants and a whole-row collection. */
export const ZONE_SLOTS = [
  { k: "a", source: "plant", n: 1, name: "Plant A" },
  { k: "b", source: "plant", n: 2, name: "Plant B" },
  { k: "row", source: "row", n: 0, name: "Whole row" },
] as const;

/**
 * The day's zone reads after a save. A form drawn from the entry as it stands
 * (`upToDate`) sends every read, so what it sent is the day's reads and an
 * emptied one is taken out. A form that is out of date only adds: a read it
 * sent replaces that read and the others stay. When the page says which boxes
 * the person changed (`changed`), an out-of-date read takes only those parts
 * and keeps the rest of the newer save, since a box left as it was drawn
 * holds the older one.
 */
export function zonesAfter(sent: ZoneRead[], before: ZoneRead[] | undefined, upToDate: boolean, changed: Set<string> | null): ZoneRead[] {
  const slot = (r: ZoneRead) => `${r.zone}|${r.source}|${r.n}`;
  const mine = sent.flatMap((r) => {
    if (upToDate || !changed) return [r];
    const k = ZONE_SLOTS.find((s) => s.source === r.source && s.n === r.n)?.k;
    const was = before?.find((x) => slot(x) === slot(r));
    const read: ZoneRead = { zone: r.zone, source: r.source, n: r.n };
    for (const { k: p } of ZONE_PARTS) {
      const v = changed.has(`z${r.zone}_${k}_${p}`) ? r[p] : was?.[p];
      if (v !== undefined) read[p] = v;
    }
    return read.ec !== undefined || read.ph !== undefined || read.ml !== undefined ? [read] : [];
  });
  const mineSlots = new Set(mine.map(slot));
  return (upToDate ? mine : [...(before ?? []).filter((r) => !mineSlots.has(slot(r))), ...mine]).sort((x, y) => x.zone - y.zone || x.n - y.n);
}

const show = (n: number) => String(n);

/**
 * The one number the server keeps for a box: undefined when it is empty, NaN
 * when it is refused (not a number, a comma that reads two ways, or outside
 * the box's limits), and otherwise rounded to the places the box keeps.
 */
export function cleanReading(raw: string, lim: Pick<Limits, "min" | "max" | "places">): number | undefined {
  const r = readNumber(raw);
  if (r.problem) return NaN;
  if (r.value === undefined) return undefined;
  if (r.value < lim.min || r.value > lim.max) return NaN;
  return roundTo(r.value, lim.places);
}

/** What the form says under a box. An error stops the save; a warning never does. */
export type Judged = { value?: number; error?: string; warn?: string };

/**
 * Check one box as it is typed. `ref` is what the reading is compared with to
 * catch a slipped decimal point: the room's target when it has one, else the
 * last reading. `ph` marks a pH box, where a value outside 4 to 8.5 is likely
 * an EC typed in the wrong box.
 */
export function judgeReading(raw: string, lim: Limits, ref?: { last?: number; target?: [number, number] }, ph = false): Judged {
  const r = readNumber(raw);
  if (r.problem === "ambiguous") {
    const s = raw.trim();
    return { error: `${s} could be ${show(Number(s.replace(",", "")))} or ${show(Number(s.replace(",", ".")))}. Type it with a point for decimals, or with no comma.` };
  }
  if (r.problem) return { error: "That is not a number. Type it like 78.5, with a point for decimals." };
  if (r.value === undefined) return {};
  const v = r.value;
  const unit = lim.unit ? ` ${lim.unit}` : "";
  if (v < lim.min || v > lim.max) return { error: `That is outside ${show(lim.min)} to ${show(lim.max)}${unit}. Check the number and the unit.` };
  if (ph && (v < 4 || v > 8.5)) return { value: v, warn: `A pH of ${show(v)} is unusual. Check it is not the EC.` };
  const mid = ref?.target ? (ref.target[0] + ref.target[1]) / 2 : undefined;
  const against = mid && mid > 0 ? mid : ref?.last && ref.last > 0 ? ref.last : undefined;
  if (against !== undefined && v > 0 && (v > against * 5 || v < against / 5)) {
    const what = mid && mid > 0 ? `the target of ${show(ref!.target![0])} to ${show(ref!.target![1])}` : `the last reading of ${show(against)}`;
    return { value: v, warn: `${show(v)} is far from ${what}. Check the decimal point.` };
  }
  return { value: v };
}

/* ------------------------------ photos ------------------------------ */

/** The photo types the site stores, with the ending each is stored under. Served as the type WE name, never the browser's. */
export const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };

/** A key the object holds itself. A plain object also answers to "constructor" and "toString". */
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** The ending a photo type is stored under, or undefined for a type the site does not keep. The type comes from the sender. */
export const photoExt = (type: string): string | undefined => (own(PHOTO_TYPES, type) ? PHOTO_TYPES[type] : undefined);

/** One request carries both photos, and the hosting refuses a request over about 4.5 MB whole. */
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024;

export const photoFits = (f: { type: string; size: number }) => !!photoExt(f.type) && f.size > 0 && f.size <= PHOTO_MAX_BYTES;

/** "HEIF", "TIFF", "GIF" for a sentence about a file the site does not take; "" when nothing names it. */
export function photoKind(f: { type: string; name: string }): string {
  const fromType = /^image\/([a-z0-9.+-]+)$/i.exec(f.type)?.[1];
  const fromName = /\.([a-z0-9]{2,5})$/i.exec(f.name)?.[1];
  const k = (fromType ?? fromName ?? "").replace(/^x-/, "").replace(/\+xml$/, "");
  return k ? k.toUpperCase() : "";
}

/* ------------------------------ what the page says ------------------------------ */

/** A zone box's error code, "z2_a_ph", in words: "Zone 2, Plant A, pH". Null for anything else. */
export function zoneBoxName(code: string): string | null {
  const m = /^z(\d{1,2})_(a|b|row)_(ec|ph|ml)$/.exec(code);
  if (!m) return null;
  const slot = ZONE_SLOTS.find((s) => s.k === m[2])!;
  const part = ZONE_PARTS.find((p) => p.k === m[3])!;
  return `Zone ${Number(m[1])}, ${slot.name}, ${part.label}`;
}

/**
 * The sentence for a refusal in the address (?err=). Only codes the action
 * sends are printed; anything else in the address prints nothing, so a link
 * cannot put words of its own on the form.
 */
export function entryError(code: string | undefined, labels: Record<string, string>): string | null {
  if (!code) return null;
  switch (code) {
    case "date":
      return "That day has not happened yet, or is not a date. Nothing was saved.";
    case "runoff":
      return "One of the runoff reads is not a number. Nothing was saved.";
    case "empty":
      return "Enter at least one reading, a runoff read or an observation.";
    case "photo":
      return "Nothing was saved. The canopy photo was the only thing entered, and it is not a JPEG, PNG, WebP or HEIC under 4 MB.";
    case "sheet":
      return "Nothing was saved. The sheet photo was the only thing entered, and it is not a JPEG, PNG, WebP or HEIC under 4 MB. Type the reads instead.";
  }
  const name = own(labels, code) ? labels[code] : zoneBoxName(code);
  return name ? `Nothing was saved. Check the ${name} box: it needs a number in its range, with a point for decimals.` : null;
}

/** Where the day's video stands after the readings were saved while it was going up (saved=entry). */
export type VideoAfter = "going" | "on" | "lost";

/**
 * The sentence for a save that landed back on the form (?saved=). `video` is
 * the day's video after a saved=entry; `picked` is how many photo boxes still
 * hold a file, which they do when the page caught the save itself and not
 * after a full reload.
 */
export function entrySaved(code: string | undefined, { video, picked = 0 }: { video?: VideoAfter; picked?: number } = {}): string | null {
  switch (code) {
    case "entry":
      if (video === "on") return "The readings and the video are saved.";
      if (video === "lost") return "The readings are saved. The video did not upload, so it is not on this day.";
      return video === "going" ? "The readings are saved. The video is still uploading, so keep this page open. The room page opens when it is done." : "The readings are saved.";
    case "photo":
      return "The entry is saved without the canopy photo. That photo is not a JPEG, PNG, WebP or HEIC under 4 MB. Pick another one below and save again.";
    case "sheet":
      return "The entry is saved without the sheet photo. That photo is not a JPEG, PNG, WebP or HEIC under 4 MB. Pick another one below and save again.";
    case "photos":
      return "The entry is saved without its two photos. Neither is a JPEG, PNG, WebP or HEIC under 4 MB. Pick them again below and save again.";
    case "store":
      if (picked > 1) return "The entry is saved, but storage did not take the photos. They are still picked below, so save again in a minute.";
      if (picked === 1) return "The entry is saved, but storage did not take the photo. It is still picked below, so save again in a minute.";
      return "The entry is saved, but storage did not take the photo. Pick it again below and save in a minute.";
    default:
      return null;
  }
}

/* ------------------------------ days ------------------------------ */

/** The last weekday before `today` ("YYYY-MM-DD"): yesterday, or Friday on a Sunday or a Monday. Entries are due on weekdays. */
export function lastWeekdayBefore(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  do {
    d.setUTCDate(d.getUTCDate() - 1);
  } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}
