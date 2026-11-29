import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanReading, entryError, entrySaved, judgeReading, lastWeekdayBefore, photoExt, photoFits, photoKind, readNumber, roundTo, zoneBoxName, zonesAfter, ZONE_PARTS } from "../entry";
import { plan, typedBoxes, type Copy } from "../keeptyped";
import type { ZoneRead } from "../types";
import { CHECKIN_FIELDS } from "../site";
import { looksLikeVideo } from "../video";

/**
 * The day's entry form (lib/entry.ts): how a typed reading is read and kept,
 * what is caught before a save, and what the page may print. Plus the two
 * KeepTyped choices the entry form uses, and the video's first-bytes check.
 */

const lim = (id: string) => {
  const f = CHECKIN_FIELDS.find((x) => x.id === id)!;
  return { label: f.label, unit: f.unit, min: f.min, max: f.max, places: f.places };
};

test("readings: a point is a decimal point, a lone comma is a decimal comma", () => {
  assert.deepEqual(readNumber("78.25"), { value: 78.25 });
  assert.deepEqual(readNumber(" 61 "), { value: 61 });
  assert.deepEqual(readNumber(".5"), { value: 0.5 });
  assert.deepEqual(readNumber("5."), { value: 5 });
  assert.deepEqual(readNumber("1,8"), { value: 1.8 });
  assert.deepEqual(readNumber("0,85"), { value: 0.85 });
  assert.deepEqual(readNumber(",5"), { value: 0.5 });
  assert.deepEqual(readNumber("12,5"), { value: 12.5 });
  // Four places after the comma cannot be a thousands comma.
  assert.deepEqual(readNumber("1,8000"), { value: 1.8 });
  // A leading zero cannot start a thousands group.
  assert.deepEqual(readNumber("0,125"), { value: 0.125 });
  assert.deepEqual(readNumber(""), {});
  assert.deepEqual(readNumber("   "), {});
});

test("readings: a comma that reads two ways is refused, never guessed", () => {
  assert.deepEqual(readNumber("1,800"), { problem: "ambiguous" });
  assert.deepEqual(readNumber("1,180"), { problem: "ambiguous" });
  assert.deepEqual(readNumber("920,500"), { problem: "ambiguous" });
  // Commas that can only be thousands are dropped.
  assert.deepEqual(readNumber("1,800.5"), { value: 1800.5 });
  assert.deepEqual(readNumber("12,345,678"), { value: 12345678 });
  for (const junk of ["abc", "7 8", "1e3", "1.2.3", "5,", "1.800,5", "--1", "0x10"]) assert.deepEqual(readNumber(junk), { problem: "nan" }, junk);
});

test("readings: the server keeps one more place than a meter shows, and refuses what the form refuses", () => {
  assert.equal(cleanReading("78.25", lim("tempF")), 78.25);
  assert.equal(cleanReading("78.257", lim("tempF")), 78.26);
  assert.equal(cleanReading("2.345", lim("feedEc")), 2.345);
  assert.equal(cleanReading("1,8", lim("feedEc")), 1.8);
  assert.equal(cleanReading("920.5", lim("ppfd")), 920.5);
  // Shots per day is a count.
  assert.equal(cleanReading("4.6", lim("shotsPerDay")), 5);
  assert.equal(cleanReading("", lim("tempF")), undefined);
  assert.ok(Number.isNaN(cleanReading("1,800", lim("co2"))));
  assert.ok(Number.isNaN(cleanReading("abc", lim("rh"))));
  // 25.5 is a Celsius reading in the Fahrenheit box.
  assert.ok(Number.isNaN(cleanReading("25.5", lim("tempF"))));
  assert.ok(Number.isNaN(cleanReading("101", lim("rh"))));
  const ml = ZONE_PARTS.find((p) => p.k === "ml")!;
  assert.equal(cleanReading("152.5", ml), 152.5);
  assert.equal(cleanReading("0", ml), 0);
  assert.equal(roundTo(0.1 + 0.2, 3), 0.3);
});

test("readings: a slip is caught on its box, and only a refusal stops the save", () => {
  const ec = lim("feedEc");
  // A decimal comma Chrome would have dropped: 18 against a last reading of 2.4.
  const far = judgeReading("18", ec, { last: 2.4 });
  assert.equal(far.error, undefined);
  assert.equal(far.warn, "18 is far from the last reading of 2.4. Check the decimal point.");
  // A target wins over the last reading.
  assert.equal(judgeReading("0.3", ec, { last: 2.4, target: [2, 3] }).warn, "0.3 is far from the target of 2 to 3. Check the decimal point.");
  assert.deepEqual(judgeReading("2.6", ec, { last: 2.4, target: [2, 3] }), { value: 2.6 });
  // Nothing to compare with: quiet.
  assert.deepEqual(judgeReading("18", ec), { value: 18 });
  // Zero is a real reading (no runoff) and is never far.
  assert.deepEqual(judgeReading("0", ec, { last: 2.4 }), { value: 0 });
  // An EC typed in a pH box.
  const ph = ZONE_PARTS.find((p) => p.k === "ph")!;
  assert.equal(judgeReading("3.4", ph, undefined, true).warn, "A pH of 3.4 is unusual. Check it is not the EC.");
  assert.deepEqual(judgeReading("6.1", ph, undefined, true), { value: 6.1 });
  // Refusals.
  assert.equal(judgeReading("1,800", lim("co2")).error, "1,800 could be 1800 or 1.8. Type it with a point for decimals, or with no comma.");
  assert.equal(judgeReading("25.5", lim("tempF")).error, "That is outside 40 to 120 °F. Check the number and the unit.");
  assert.match(judgeReading("seven", lim("rh")).error ?? "", /^That is not a number/);
  assert.deepEqual(judgeReading("", lim("rh"), { last: 50 }), {});
});

test("photos: the four types the site keeps, under 4 MB, and the name of one it does not", () => {
  assert.equal(photoFits({ type: "image/jpeg", size: 900_000 }), true);
  assert.equal(photoFits({ type: "image/heic", size: 2_000_000 }), true);
  assert.equal(photoFits({ type: "image/heif", size: 2_000_000 }), false);
  assert.equal(photoFits({ type: "image/tiff", size: 2_000_000 }), false);
  assert.equal(photoFits({ type: "image/jpeg", size: 0 }), false);
  assert.equal(photoFits({ type: "image/png", size: 5 * 1024 * 1024 }), false);
  assert.equal(photoKind({ type: "image/heif", name: "canopy.heif" }), "HEIF");
  assert.equal(photoKind({ type: "image/tiff", name: "scan" }), "TIFF");
  assert.equal(photoKind({ type: "", name: "sheet.tif" }), "TIF");
  assert.equal(photoKind({ type: "", name: "sheet" }), "");
  // The type comes from the sender: a name every plain object answers to is not a type.
  assert.equal(photoExt("image/png"), "png");
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(photoExt(k), undefined, k);
    assert.equal(photoFits({ type: k, size: 1000 }), false, k);
  }
});

test("the page prints only the codes the action sends", () => {
  const labels = { tempF: "Temperature", feedEc: "Feed EC" };
  assert.equal(entryError("feedEc", labels), "Nothing was saved. Check the Feed EC box: it needs a number in its range, with a point for decimals.");
  assert.equal(entryError("z2_a_ph", labels), "Nothing was saved. Check the Zone 2, Plant A, pH box: it needs a number in its range, with a point for decimals.");
  assert.match(entryError("empty", labels) ?? "", /^Enter at least one reading/);
  assert.equal(entryError("Your session has expired: call 555-0100", labels), null);
  assert.equal(entryError("z99_x_ph", labels), null);
  assert.equal(entryError(undefined, labels), null);
  // Names every plain object answers to printed JavaScript on the form.
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) assert.equal(entryError(k, labels), null, k);
  assert.equal(zoneBoxName("z1_row_ml"), "Zone 1, Whole row, mL");
  assert.match(entrySaved("photo") ?? "", /^The entry is saved without the canopy photo/);
  assert.equal(entrySaved("<b>hi</b>"), null);
  assert.equal(entrySaved(undefined), null);
  assert.equal(entrySaved("constructor"), null);
});

test("the page's line after a save follows the video and the photos still picked", () => {
  assert.match(entrySaved("entry", { video: "going" }) ?? "", /video is still uploading.*The room page opens when it is done/);
  assert.equal(entrySaved("entry", { video: "on" }), "The readings and the video are saved.");
  assert.equal(entrySaved("entry", { video: "lost" }), "The readings are saved. The video did not upload, so it is not on this day.");
  // An address typed by hand, with no upload in the page's life.
  assert.equal(entrySaved("entry"), "The readings are saved.");
  // Storage refused the photo: after a full reload the box is empty, caught by the page it is still picked.
  assert.match(entrySaved("store") ?? "", /Pick it again below/);
  assert.match(entrySaved("store", { picked: 1 }) ?? "", /It is still picked below, so save again in a minute\.$/);
  assert.match(entrySaved("store", { picked: 2 }) ?? "", /did not take the photos\. They are still picked below/);
});

test("zone reads: an up-to-date form sets them, an out-of-date one never undoes a newer save", () => {
  const read = (zone: number, n: number, v: Partial<ZoneRead>): ZoneRead => ({ zone, source: n ? "plant" : "row", n, ...v });
  const saved = [read(1, 1, { ec: 2.1, ph: 6.1, ml: 120 }), read(1, 2, { ec: 2.3, ph: 6, ml: 110 })];
  // Drawn from the entry as it stands: what was sent is the day's reads, so an emptied one goes.
  assert.deepEqual(zonesAfter([read(1, 1, { ec: 2.2, ph: 6.1, ml: 120 })], saved, true, new Set()), [read(1, 1, { ec: 2.2, ph: 6.1, ml: 120 })]);
  // Out of date, no list (scripts off, an older page): a sent read replaces its slot, the rest stay.
  assert.deepEqual(zonesAfter([read(1, 1, { ec: 1.9, ph: 6.1, ml: 120 })], saved, false, null), [read(1, 1, { ec: 1.9, ph: 6.1, ml: 120 }), saved[1]]);
  // Out of date with the list: somebody corrected Plant A's EC to 2.1 since; the person changed only its mL.
  const stale = [read(1, 1, { ec: 1.8, ph: 6.1, ml: 140 }), read(1, 2, { ec: 2.3, ph: 6, ml: 110 })];
  assert.deepEqual(zonesAfter(stale, saved, false, new Set(["z1_a_ml"])), [read(1, 1, { ec: 2.1, ph: 6.1, ml: 140 }), saved[1]]);
  // A read the newer save took out, left untouched on the old form, stays out.
  assert.deepEqual(zonesAfter([read(2, 0, { ec: 3 })], saved, false, new Set()), saved);
  // A read the person typed on the old form is added.
  assert.deepEqual(zonesAfter([read(2, 0, { ec: 3 })], saved, false, new Set(["z2_row_ec"])), [...saved, read(2, 0, { ec: 3 })]);
});

test("days: the day before is the last weekday, Friday on a weekend or a Monday", () => {
  assert.equal(lastWeekdayBefore("2026-11-24"), "2026-11-23"); // Tuesday -> Monday
  assert.equal(lastWeekdayBefore("2026-11-28"), "2026-11-27"); // Saturday -> Friday
  assert.equal(lastWeekdayBefore("2026-11-29"), "2026-11-27"); // Sunday -> Friday
  assert.equal(lastWeekdayBefore("2026-11-30"), "2026-11-27"); // Monday -> Friday
  assert.equal(lastWeekdayBefore("2026-03-02"), "2026-02-27"); // Monday across a month
});

test("video: the first bytes say whether a file is a video", () => {
  const ascii = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
  assert.equal(looksLikeVideo(ascii("\0\0\0\x18ftypmp42")), true); // MP4
  assert.equal(looksLikeVideo(ascii("\0\0\0\x14ftypqt  ")), true); // an iPhone MOV
  assert.equal(looksLikeVideo(ascii("\0\0\0\x08wide")), true); // an older QuickTime file
  assert.equal(looksLikeVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])), true); // WebM
  assert.equal(looksLikeVideo(ascii("hello, this is a text file")), false);
  assert.equal(looksLikeVideo(new Uint8Array(0)), false);
  assert.equal(looksLikeVideo(new Uint8Array(16)), false);
});

test("keep typed: the entry form's copy is offered after a tap away, and only offered", () => {
  const copy: Copy = { at: 1, fields: { tempF: ["77"], seen: ["0"] } };
  const form = { tempF: [""], seen: ["0"] };
  // Other forms keep an unsent copy quietly, as before.
  assert.equal(plan({ copy, form, refused: false, done: false }), "none");
  assert.equal(plan({ copy, form, refused: false, done: false, offerUnsent: true }), "offer");
  // Never offered when the form already shows it, or once the page says saved.
  assert.equal(plan({ copy, form: { tempF: ["77"], seen: ["0"] }, refused: false, done: false, offerUnsent: true }), "none");
  assert.equal(plan({ copy, form, refused: false, done: true, offerUnsent: true }), "clear");
  // A sent copy behaves as it always did.
  const sent: Copy = { ...copy, sent: 2, from: "/f/demo/checkin?room=r" };
  assert.equal(plan({ copy: sent, form, refused: true, done: false, offerUnsent: true }), "restore");
  assert.equal(plan({ copy: sent, form, refused: false, done: false, offerUnsent: true }), "offer");
});

test("keep typed: the entry's copy holds only what was typed, so it never brings back an older save", () => {
  // The day held RH 50 and PPFD 900. The grower typed 77 and was called away.
  const drawn = { tempF: [""], rh: ["50"], ppfd: ["900"], photoRemove: [] };
  const copy: Copy = { at: 1, fields: typedBoxes(drawn, { ...drawn, tempF: ["77"] }) };
  assert.deepEqual(copy.fields, { tempF: ["77"] });
  // The consultant set RH to 55 since. Putting the copy back writes the
  // temperature only, so RH keeps 55 (before, it went back to 50).
  const newer = { tempF: [""], rh: ["55"], ppfd: ["900"], photoRemove: [] };
  assert.equal(plan({ copy, form: newer, refused: false, done: false, offerUnsent: true }), "offer");
  // An emptied box is something typed: it goes back empty, and takes the reading out on the save.
  assert.deepEqual(typedBoxes(drawn, { ...drawn, ppfd: [""] }), { ppfd: [""] });
  // A number written another way is not typed in ("1.80" for 1.8).
  assert.deepEqual(typedBoxes({ feedEc: ["1.8"] }, { feedEc: ["1.80"] }), {});
  // Once the page draws what was typed, there is nothing to offer, and a sent copy is confirmed.
  const shown = { ...newer, tempF: ["77"] };
  assert.equal(plan({ copy, form: shown, refused: false, done: false, offerUnsent: true }), "none");
  assert.equal(plan({ copy: { ...copy, sent: 2 }, form: shown, refused: false, done: false, offerUnsent: true }), "clear");
});

test("keep typed: a tick put back names the photo it was ticked beside", () => {
  // "Take it off this day" was ticked for photo P1; its value is P1's address.
  const p1 = "https://store/demo/r/2026-11-09-p1.png";
  const copy = typedBoxes({ photoRemove: [] }, { photoRemove: [p1] });
  assert.deepEqual(copy, { photoRemove: [p1] });
  // P2 is on the day now. KeepTyped ticks only a box whose value the copy
  // holds, which P2's box is not, and saveCheckin takes off only the photo
  // the tick names.
  const p2 = "https://store/demo/r/2026-11-09-p2.png";
  assert.equal(copy.photoRemove.includes(p2), false);
});
