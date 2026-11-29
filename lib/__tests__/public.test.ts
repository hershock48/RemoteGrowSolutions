import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { inquiryHref, inquiryProblems, repeatToken, typedInquiry, wholeCount } from "../inquiry";
import { irrigation, missingFeed, ml } from "../irrigation";
import { once } from "../once";
import { quote } from "../pricing";
import { SAMPLE_DAY, SAMPLE_NOW, SAMPLE_ROOM } from "../sample";
import { SCHEMA } from "../schema";

test("inquiry: a name and one way to answer are all that is required", () => {
  assert.deepEqual(inquiryProblems({ name: "Dana", email: "dana@lakeside.farm", phone: "" }), []);
  assert.deepEqual(inquiryProblems({ name: "Dana", email: "", phone: "555 0100" }), []);
  assert.deepEqual(inquiryProblems({ name: "", email: "dana@lakeside.farm", phone: "" }), ["name"]);
  assert.deepEqual(inquiryProblems({ name: "Dana", email: "", phone: "" }), ["contact"]);
  assert.deepEqual(inquiryProblems({ name: "", email: "", phone: "" }), ["name", "contact"]);
});

test("inquiry: an email the browser accepts but nobody can answer is blamed on the email box", () => {
  // The audit's case: type=email lets this through, and it used to be blamed on the phone box.
  assert.deepEqual(inquiryProblems({ name: "Dana", email: "grower@lakesidefarm", phone: "" }), ["email"]);
  // Typed with a phone too: still refused, since Jake would write to it.
  assert.deepEqual(inquiryProblems({ name: "Dana", email: "grower@lakesidefarm", phone: "555 0100" }), ["email"]);
  assert.deepEqual(inquiryProblems({ name: "", email: "grower@", phone: "" }), ["name", "email"]);
});

test("inquiry: what was typed goes back as typed, cut to each box's limit", () => {
  const fd = new FormData();
  fd.set("name", "  Dana Reyes ");
  fd.set("note", "Line one\r\nLine two");
  fd.set("rooms", "6 to 8");
  fd.set("lights", "9".repeat(60));
  fd.set("once", "0123456789abcdef0123456789abcdef");
  fd.set("email", "");
  const v = typedInquiry(fd);
  assert.equal(v.name, "  Dana Reyes ");
  assert.equal(v.note, "Line one\r\nLine two");
  assert.equal(v.rooms, "6 to 8");
  assert.equal(v.lights?.length, 40);
  assert.equal("once" in v, false);
  assert.equal("email" in v, false);
});

test("inquiry: a send with no token is known again by its caller and its words", async () => {
  const words = { name: "Dana", email: "dana@lakeside.farm", note: "Two rooms run hot.\nRunoff EC climbs." };
  const first = await repeatToken("10.1.2.3", words);
  // The shape OnceToken writes, so once() stores it like any other token.
  assert.match(first, /^[0-9a-f]{32}$/);
  // A reload of the thanks page posts the same words from the same caller.
  assert.equal(await repeatToken("10.1.2.3", { ...words }), first);
  // A space at either end is not a new send: the action stores each box trimmed.
  assert.equal(await repeatToken("10.1.2.3", { ...words, name: " Dana " }), first);
  // One changed word, a box filled in, or another caller is a new send.
  assert.notEqual(await repeatToken("10.1.2.3", { ...words, note: "Two rooms run hot.\nRunoff EC climbs. Veg too." }), first);
  assert.notEqual(await repeatToken("10.1.2.3", { ...words, phone: "555 0100" }), first);
  assert.notEqual(await repeatToken("10.1.2.4", words), first);

  const pg = new PGlite();
  await pg.exec(SCHEMA);
  const q = { query: async (sql: string, params?: unknown[]) => ({ rows: (await pg.query(sql, params as never[])).rows as Record<string, unknown>[] }) };
  assert.equal(await once(first, q), true);
  assert.equal(await once(await repeatToken("10.1.2.3", words), q), false);
  await pg.close();
});

test("inquiry: the estimator's link carries whole numbers only", () => {
  assert.equal(inquiryHref("300", "4"), "/?lights=300&rooms=4#inquiry");
  assert.equal(inquiryHref(100.9, 2.9), "/?lights=100&rooms=2#inquiry");
  assert.equal(inquiryHref("", ""), "/#inquiry");
  assert.equal(inquiryHref("-5", "0"), "/#inquiry");
  assert.equal(inquiryHref("300", "<script>"), "/?lights=300#inquiry");
  assert.equal(wholeCount(null), "");
  assert.equal(wholeCount("1e3"), "1000");
  assert.equal(wholeCount("abc"), "");
  assert.equal(wholeCount("1000001"), "");
});

test("calculator: names the feed box that is missing, in screen order", () => {
  const full = { emittersPerPlant: 2, emitterGph: 0.5, shotMin: 5, shotsPerDay: 8 };
  assert.equal(missingFeed(full), null);
  assert.equal(missingFeed({ ...full, shotsPerDay: 0 }), "shotsPerDay");
  assert.equal(missingFeed({ ...full, emitterGph: Number("") }), "emitterGph");
  assert.equal(missingFeed({ ...full, shotMin: NaN }), "shotMin");
  assert.equal(missingFeed({ ...full, emittersPerPlant: -2, shotsPerDay: 0 }), "emittersPerPlant");
  // Missing feed is exactly when the runoff percentage cannot be had with runoff typed.
  for (const k of ["emittersPerPlant", "emitterGph", "shotMin", "shotsPerDay"] as const) assert.equal(irrigation({ ...full, [k]: 0, runoffMl: 300 }).runoffPct, null);
});

test("calculator: a rounded net of minus zero prints as 0, and other numbers as before", () => {
  const r = irrigation({ emittersPerPlant: 2, emitterGph: 0.5, shotMin: 5, shotsPerDay: 8, runoffMl: 2524 });
  assert.ok(r.netMl! < 0 && r.netMl! > -0.5);
  assert.equal(ml(r.netMl), "0");
  assert.equal(ml(-476.3), "-476");
  assert.equal(ml(2523.7), "2,524");
  assert.equal(ml(NaN), "NaN");
  assert.equal(ml(null), "");
});

test("the home page's sample room shows one reading out of range, the runoff EC", () => {
  const t = SAMPLE_ROOM.targets;
  const inside = (v: number, [lo, hi]: [number, number]) => v >= lo && v <= hi;
  assert.ok(inside(SAMPLE_NOW.tempF, t.tempF));
  assert.ok(inside(SAMPLE_NOW.rh, t.rh));
  assert.ok(inside(SAMPLE_NOW.runoffPct, t.runoffPct));
  assert.ok(SAMPLE_NOW.runoffEc > t.runoffEcMax!);
  assert.ok(SAMPLE_DAY > 0 && SAMPLE_DAY < SAMPLE_ROOM.flowerDays);
  // Kept small, so the drawing stays light on the home page.
  assert.ok((SAMPLE_ROOM.benches ?? 0) <= 4);
});

test("estimator defaults still quote Professional", () => {
  assert.equal(quote(300, 4).tier.slug, "professional");
});
