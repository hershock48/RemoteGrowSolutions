import { test } from "node:test";
import assert from "node:assert/strict";
import { limiter } from "../ratelimit";
import { slugify } from "../forms";
import {
  adminAttempt,
  ADMIN_LIMITS,
  doorsFor,
  facilitiesNamed,
  facilityOf,
  facilityPath,
  growerAttempt,
  GROWER_LIMITS,
  growerCounters,
  leftLine,
  looseName,
  minutes,
  opened,
  readCount,
  returnPath,
  signInGrower,
  takeTry,
  type Attempt,
} from "../signin";

/**
 * Signing in, 2026-11-28 (the auth findings of the audit). The limits run on
 * the real counter from lib/ratelimit.ts. Every passcode, name and address
 * here is made up for the test.
 */

let run = 0;
/** A fresh set of grower counters: the counter keeps its state by name for the life of the process. */
function growerDoor() {
  run += 1;
  return {
    address: limiter(`t${run}-address`, GROWER_LIMITS.address),
    pair: limiter(`t${run}-pair`, GROWER_LIMITS.pair),
    door: limiter(`t${run}-door`, GROWER_LIMITS.door),
  };
}

/** One grower try, through the function clientLogin runs. `right` says whether the passcode opens the facility. */
const grower = (l: ReturnType<typeof growerDoor>, address: string, slug: string, right: boolean) =>
  growerAttempt(l, address, doorsFor([slug], slug), () => (right ? { slug } : null));
const answered = (a: Attempt<unknown>) => !("slow" in a);

test("limits: five wrong tries at one facility from one address, then a wait", () => {
  const l = growerDoor();
  const tries = Array.from({ length: 6 }, (_, i) => grower(l, "10.0.0.1", "north", false));
  assert.deepEqual(tries.map(answered), [true, true, true, true, true, false]);
  assert.deepEqual(tries.slice(0, 5).map((t) => ("left" in t ? t.left : -1)), [4, 3, 2, 1, 0]);
  const last = tries[4];
  assert.ok("left" in last && last.wait > 0 && last.wait <= 600, "the fifth wrong try says how long the wait is");
  const refused = tries[5];
  assert.ok("slow" in refused && refused.slow > 0 && refused.slow <= 600);
});

test("limits: a right sign-in somewhere else no longer wipes the count (RX01, RP01)", () => {
  const l = growerDoor();
  const me = "10.0.0.2";
  // Four wrong at a facility that is not theirs, one right at the demo, and again.
  for (let i = 0; i < 4; i++) assert.ok(answered(grower(l, me, "north", false)));
  assert.ok("ok" in grower(l, me, "demo", true));
  assert.ok(answered(grower(l, me, "north", false)), "the fifth wrong try is still answered");
  assert.ok(!answered(grower(l, me, "north", false)), "the sixth is refused: the demo sign-in cleared nothing at north");
  // Before 2026-11-28 the same run went on for ever: 4 wrong, 1 right, 4 wrong...
  let checked = 0;
  for (let round = 0; round < 50; round++) {
    for (let i = 0; i < 4; i++) if (answered(grower(l, me, "north", false))) checked += 1;
    grower(l, me, "demo", true);
  }
  assert.equal(checked, 0, "every further guess at north is refused while the window lasts");
});

test("limits: a right sign-in forgets only its own address's wrong tries at its own facility", () => {
  const l = growerDoor();
  const crew = "10.0.0.3";
  for (let i = 0; i < 4; i++) grower(l, crew, "north", false);
  assert.ok("ok" in grower(l, crew, "north", true));
  // The crew mistyped four times and then got in: they have their five back.
  const after = grower(l, crew, "north", false);
  assert.ok("left" in after && after.left === 4);
  // The facility's count from everyone together is not cleared by a right try.
  assert.equal(l.door.left("north"), GROWER_LIMITS.door.max - 5);
});

test("limits: thirty wrong tries an hour at one facility from every address together", () => {
  const l = growerDoor();
  for (let i = 0; i < 30; i++) assert.ok(answered(grower(l, `10.1.0.${i}`, "north", false)), `try ${i + 1}`);
  const fresh = grower(l, "10.1.9.9", "north", false);
  assert.ok("slow" in fresh && fresh.slow > 600, "a new address is refused too, for up to an hour");
  // Another facility is not held up by it.
  assert.ok(answered(grower(l, "10.1.9.9", "south", false)));
});

test("limits: a crew's wrong tries at their facility do not hold up another facility on the same connection", () => {
  const l = growerDoor();
  for (let i = 0; i < 5; i++) grower(l, "10.0.0.4", "north", false);
  assert.ok(!answered(grower(l, "10.0.0.4", "north", false)));
  assert.ok("ok" in grower(l, "10.0.0.4", "south", true));
});

test("limits: twenty wrong tries in ten minutes from one address, whatever names are typed", () => {
  const l = growerDoor();
  for (let i = 0; i < 20; i++) assert.ok(answered(grower(l, "10.0.0.5", `made-up-${i}`, false)));
  assert.ok(!answered(grower(l, "10.0.0.5", "made-up-20", false)));
  assert.ok(answered(grower(l, "10.0.0.6", "made-up-20", false)), "another address is not held up");
});

test("limits: a name nobody has is counted exactly like one somebody has", () => {
  assert.deepEqual(doorsFor([], "Foo Bar Farm"), ["?foobarfarm"]);
  assert.deepEqual(doorsFor(["foo-bar"], "Foo Bar Farm"), ["foo-bar"]);
  const l = growerDoor();
  const unknown = Array.from({ length: 6 }, () => growerAttempt(l, "10.0.0.7", doorsFor([], "Foo Bar"), () => null));
  const known = Array.from({ length: 6 }, () => grower(l, "10.0.0.8", "north", false));
  assert.deepEqual(unknown.map(answered), known.map(answered));
  assert.deepEqual(
    unknown.map((t) => ("left" in t ? t.left : "slow")),
    known.map((t) => ("left" in t ? t.left : "slow"))
  );
});

test("limits: tries sent at the same moment are counted before any is checked", () => {
  const l = growerDoor();
  const counters = growerCounters(l, "10.0.0.9", ["north"]);
  // Thirty tries that all reach the count before the first check finishes.
  const waits = Array.from({ length: 30 }, () => takeTry(counters));
  assert.equal(waits.filter((w) => w === 0).length, 5, "five go ahead; the other twenty-five are refused");
});

test("limits: the consultant door keeps its own count", () => {
  run += 1;
  const admin = { address: limiter(`t${run}-admin`, ADMIN_LIMITS.address), door: limiter(`t${run}-admin-door`, ADMIN_LIMITS.door) };
  const l = growerDoor();
  for (let i = 0; i < 5; i++) grower(l, "10.0.1.1", "north", false);
  const a = adminAttempt(admin, "10.0.1.1", () => false);
  assert.ok("left" in a && a.left === 4, "five wrong grower tries cost the consultant nothing");
  assert.ok(!answered(grower(l, "10.0.1.1", "north", false)), "and the consultant's try gave the grower count nothing back");
  assert.ok("ok" in adminAttempt(admin, "10.0.1.1", () => true));
  assert.equal(admin.address.left("10.0.1.1"), ADMIN_LIMITS.address.max, "his own address's count is forgotten");
  assert.equal(admin.door.left("all"), ADMIN_LIMITS.door.max - 1, "the count from everyone keeps the wrong try");
  // Five wrong from one address, then the sixth waits.
  for (let i = 0; i < 5; i++) adminAttempt(admin, "10.0.1.2", () => false);
  assert.ok("slow" in adminAttempt(admin, "10.0.1.2", () => true));
});

test("limits: the windows run out", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const l = growerDoor();
  for (let i = 0; i < 5; i++) grower(l, "10.0.0.10", "north", false);
  assert.ok(!answered(grower(l, "10.0.0.10", "north", false)));
  t.mock.timers.tick(10 * 60 * 1000);
  assert.ok(answered(grower(l, "10.0.0.10", "north", false)), "ten minutes later the address may try again");
});

test("limits: the counter's own parts", () => {
  run += 1;
  const c = limiter(`t${run}-parts`, { windowMs: 60_000, max: 3 });
  assert.equal(c.left("k"), 3);
  c.fail("k");
  c.fail("k");
  assert.equal(c.left("k"), 1);
  c.undo("k");
  assert.equal(c.left("k"), 2);
  c.undo("k");
  c.undo("k");
  assert.equal(c.left("k"), 3, "never below nothing");
});

/* ------------------------------ the typed name ------------------------------ */

type F = { id: string; slug: string; name: string };
const FACILITIES: F[] = [
  { id: "1", slug: "lakeside-farm", name: "Lakeside Farm" },
  { id: "2", slug: "lsf", name: "Lake Shore Farms" },
  { id: "3", slug: "cafe-verde", name: "Café Verde" },
  { id: "4", slug: "green-farm", name: "Green Farm North" },
  { id: "5", slug: "gf-two", name: "Green Farm" },
  { id: "6", slug: "pine-a", name: "Pine Ridge" },
  { id: "7", slug: "pine-b", name: "Pine Ridge" },
];
// Made before 2026-11-28, when slugify kept a hyphen the cut at 40 landed after.
const LONG = "Northern Michigan Craft Cannabis Grower Co";
const OLD_CUT = "northern-michigan-craft-cannabis-grower-";
FACILITIES.push({ id: "8", slug: OLD_CUT, name: LONG });
const look = {
  bySlug: async (s: string) => FACILITIES.find((f) => f.slug === s) ?? null,
  all: async () => FACILITIES,
};
const named = async (typed: string) => {
  const r = await facilitiesNamed(typed, look);
  return { exact: r.exact?.id ?? null, loose: r.loose.map((f) => f.id) };
};

test("names: one key for a name typed any way", () => {
  assert.equal(looseName("Lakeside Farm"), "lakesidefarm");
  assert.equal(looseName("  LAKESIDE-farm "), "lakesidefarm");
  assert.equal(looseName("Café Verde"), "cafeverde");
  assert.equal(looseName("--"), "");
});

test("names: the sign-in name, in any case, as before", async () => {
  assert.deepEqual(await named("lakeside-farm"), { exact: "1", loose: [] });
  assert.deepEqual(await named("LSF"), { exact: "2", loose: [] });
});

test("names: the facility's name as the app shows it finds its sign-in name (RE10, RP04, RG09)", async () => {
  assert.deepEqual(await named("Lakeside Farm"), { exact: null, loose: ["1"] });
  assert.deepEqual(await named("lakeside farm"), { exact: null, loose: ["1"] });
  assert.deepEqual(await named("lakesidefarm"), { exact: null, loose: ["1"] }, "hyphens left out");
  // A sign-in name the consultant chose himself: found by the name.
  assert.deepEqual(await named("Lake Shore Farms"), { exact: null, loose: ["2"] });
  assert.deepEqual(await named("cafe verde"), { exact: null, loose: ["3"] });
});

test("names: a sign-in name stored with a hyphen at the cut keeps working, typed or by the name", async () => {
  assert.equal(slugify(LONG), "northern-michigan-craft-cannabis-grower", "a new one is made without it");
  assert.deepEqual(await named(OLD_CUT), { exact: "8", loose: [] }, "typed as it was given");
  assert.deepEqual(await named(LONG), { exact: null, loose: ["8"] }, "or as the facility's name");
  assert.equal(slugify("Lakeside Farm"), "lakeside-farm");
});

test("names: a name two facilities share is tried on both; another's sign-in name does not hide it", async () => {
  assert.deepEqual(await named("Pine Ridge"), { exact: null, loose: ["6", "7"] });
  // "Green Farm" is one facility's name and, slugified, another's sign-in name.
  assert.deepEqual(await named("Green Farm"), { exact: null, loose: ["4", "5"] });
});

test("names: nothing for a name nobody has", async () => {
  assert.deepEqual(await named("Nowhere Farm"), { exact: null, loose: [] });
  assert.deepEqual(await named("   "), { exact: null, loose: [] });
});

test("names: which one the passcode opens", () => {
  const fits = (pass: string) => (f: { pass: string }) => f.pass === pass;
  const a = { pass: "1111" };
  const b = { pass: "2222" };
  const c = { pass: "1111" };
  assert.equal(opened({ exact: a, loose: [b] }, fits("1111")), a, "the exact sign-in name wins");
  assert.equal(opened({ exact: a, loose: [b] }, fits("2222")), b, "and when the passcode is another's, that one opens");
  assert.equal(opened({ exact: a, loose: [c] }, fits("1111")), a, "even when a namesake shares its passcode");
  assert.equal(opened({ exact: null, loose: [a, b] }, fits("2222")), b);
  assert.equal(opened({ exact: null, loose: [a, c] }, fits("1111")), null, "two that take one passcode: neither");
  assert.equal(opened({ exact: null, loose: [] }, fits("1111")), null);
});

/* ------------------------------ the whole try ------------------------------ */

type Stored = F & { pass: string };
/** Made-up facilities behind a store that counts its reads. */
function storeOf(list: Stored[]) {
  const reads = { n: 0 };
  const look = {
    bySlug: async (s: string) => {
      reads.n += 1;
      return list.find((f) => f.slug === s) ?? null;
    },
    all: async () => {
      reads.n += 1;
      return list;
    },
  };
  return { reads, look };
}
const signIn = (l: ReturnType<typeof growerDoor>, s: ReturnType<typeof storeOf>, address: string, typed: string, pass: string) =>
  signInGrower(l, address, typed, s.look, (named) => opened(named, (f) => f.pass === pass));
const where = (a: Attempt<Stored>) => ("ok" in a ? a.ok.slug : "slow" in a ? "slow" : `no:${a.left}`);

test("whole try: two facilities with one name and one passcode open by their sign-in names, never the other's (review of 2026-11-28)", async () => {
  // The name slugifies to the first one's sign-in name. Its grower and the second one's both type it.
  const s = storeOf([
    { id: "a", slug: "oak-hill", name: "Oak Hill", pass: "5555" },
    { id: "b", slug: "oak-hill-2", name: "Oak Hill", pass: "5555" },
  ]);
  const l = growerDoor();
  assert.equal(where(await signIn(l, s, "10.0.2.1", "Oak Hill", "5555")), "no:4", "the name they share opens neither");
  assert.equal(where(await signIn(l, s, "10.0.2.1", "OAK HILL", "5555")), "no:3");
  assert.equal(where(await signIn(l, s, "10.0.2.1", "oak-hill-2", "5555")), "oak-hill-2", "each opens by its sign-in name");
  assert.equal(where(await signIn(l, s, "10.0.2.1", "Oak-Hill", "5555")), "oak-hill");
  // With a passcode each, the shared name finds the right one.
  const own = storeOf([
    { id: "a", slug: "oak-hill", name: "Oak Hill", pass: "5555" },
    { id: "b", slug: "oak-hill-2", name: "Oak Hill", pass: "6666" },
  ]);
  assert.equal(where(await signIn(growerDoor(), own, "10.0.2.2", "Oak Hill", "6666")), "oak-hill-2");
  assert.equal(where(await signIn(growerDoor(), own, "10.0.2.3", "Oak Hill", "5555")), "oak-hill");
});

test("whole try: an address that has used its tries is turned away before the store is read (review of 2026-11-28)", async () => {
  const s = storeOf([{ id: "n", slug: "north", name: "North", pass: "7310" }]);
  const l = growerDoor();
  for (let i = 0; i < GROWER_LIMITS.address.max; i++) assert.equal(where(await signIn(l, s, "10.0.2.4", `Made Up ${i}`, "0000")).slice(0, 3), "no:");
  const before = s.reads.n;
  assert.equal(where(await signIn(l, s, "10.0.2.4", "Made Up 99", "0000")), "slow");
  assert.equal(where(await signIn(l, s, "10.0.2.4", "north", "7310")), "slow", "the right pair waits too, as before");
  assert.equal(s.reads.n, before, "neither refusal read the store");
  assert.equal(where(await signIn(l, s, "10.0.2.5", "north", "7310")), "north", "another address is not held up");
});

test("whole try: an address that keeps sending one name is turned away before the store too", async () => {
  const s = storeOf([{ id: "n", slug: "north", name: "North", pass: "7310" }]);
  const l = growerDoor();
  const seen: string[] = [];
  for (let i = 0; i < GROWER_LIMITS.address.max + 5; i++) seen.push(where(await signIn(l, s, "10.0.2.6", "north", "0000")));
  assert.deepEqual(seen.slice(0, 6), ["no:4", "no:3", "no:2", "no:1", "no:0", "slow"]);
  assert.ok(seen.slice(5).every((x) => x === "slow"));
  // Five were checked; the refusals after them counted against the address until it was spent.
  const before = s.reads.n;
  assert.equal(where(await signIn(l, s, "10.0.2.6", "north", "0000")), "slow");
  assert.equal(s.reads.n, before, "past the address limit a refusal reads nothing");
});

/* ------------------------------ where a sign-in leads ------------------------------ */

test("next: only a page of the facility signed in to", () => {
  assert.ok(facilityPath("/f/demo", "demo"));
  assert.ok(facilityPath("/f/demo/checkin?room=room_1&day=2026-11-28", "demo"));
  assert.ok(facilityPath("/f/demo?x=1", "demo"));
  for (const bad of ["/f/demox", "/f/other/rooms", "//evil.example/f/demo", "https://evil.example/f/demo", "/f/demo/../../admin", "/f/demo/%2e%2e/admin", "/f/demo\\x", "/admin", "", "f/demo"]) {
    assert.ok(!facilityPath(bad, "demo"), bad);
  }
  assert.ok(!facilityPath("/f/demo", "not a slug"));
  assert.equal(facilityOf("/f/demo/notes"), "demo");
  assert.equal(facilityOf("/admin"), null);
  assert.equal(facilityOf("//evil.example"), null);
});

test("next: the page to come back to, without the router's marker or an old outcome", () => {
  assert.equal(returnPath({ pathname: "/f/demo/checkin", search: "?room=r1&day=2026-11-28&_rsc=abc" }), "/f/demo/checkin?room=r1&day=2026-11-28");
  assert.equal(returnPath({ pathname: "/f/demo/rooms/r1", search: "?saved=checkin" }), "/f/demo/rooms/r1");
  assert.equal(returnPath({ pathname: "/f/demo/calendar", search: "?week=2026-11-23&err=date" }), "/f/demo/calendar?week=2026-11-23");
  assert.equal(returnPath({ pathname: "/f/demo", search: "" }), "/f/demo");
});

/* ------------------------------ what the doors say ------------------------------ */

test("words: tries left, then how long to wait", () => {
  assert.equal(leftLine(4, null), "4 tries left.");
  assert.equal(leftLine(1, null), "1 try left.");
  assert.equal(leftLine(0, 7), "Try again in 7 minutes.");
  assert.equal(leftLine(0, 1), "Try again in 1 minute.");
  assert.equal(leftLine(0, null), "Wait a few minutes and try again.");
  assert.equal(leftLine(null, null), "");
  assert.equal(minutes(1), 1);
  assert.equal(minutes(61), 2);
  assert.equal(readCount("3", 30), 3);
  assert.equal(readCount("31", 30), null);
  assert.equal(readCount(["3"], 30), null);
  assert.equal(readCount("3x", 30), null);
});
