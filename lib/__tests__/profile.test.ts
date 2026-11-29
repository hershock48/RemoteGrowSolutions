import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMON_ZONES, isZone, placeOf, timezoneChoices } from "../timezones";
import { LIVE_LINK_PATTERN, liveLink, rowName, savedLines } from "../livelink";
import type { SensorConnection } from "../types";

/**
 * The facility profile (2026-11-28): the timezone list that replaced a text
 * box a typo could fail, and the live-graphs address that was dropped when it
 * started http://.
 */

test("timezones: every common zone is one the server keeps time in", () => {
  for (const z of COMMON_ZONES) assert.ok(isZone(z.value), z.value);
  assert.equal(new Set(COMMON_ZONES.map((z) => z.value)).size, COMMON_ZONES.length);
  assert.equal(COMMON_ZONES[0].value, "America/Detroit");
  assert.ok(COMMON_ZONES.some((z) => z.value === "America/Menominee"), "Michigan's Central-time counties are named");
});

test("timezones: every common label is short enough to read whole in the closed box at 320", () => {
  // 22 characters is "Central, Menominee, MI", measured at 169 px of the 178 the box has.
  for (const z of COMMON_ZONES) assert.ok(z.label.length <= 22, `${z.label} (${z.label.length})`);
});

test("timezones: a zone on the list is drawn once, in the common group when it is common", () => {
  const listed = ["America/Detroit", "America/Indianapolis", "Europe/London", "America/Argentina/Buenos_Aires"];
  const { saved, regions } = timezoneChoices("America/Detroit", listed);
  assert.equal(saved, null);
  const values = regions.flatMap((r) => r.zones.map((z) => z.value));
  assert.ok(!values.includes("America/Detroit"), "Detroit is in the common group only");
  assert.deepEqual(values.sort(), ["America/Argentina/Buenos_Aires", "America/Indianapolis", "Europe/London"]);
  assert.deepEqual(
    regions.map((r) => r.label),
    ["The Americas", "Europe"]
  );
});

test("timezones: a stored zone the list does not hold stays, first and chosen", () => {
  const { saved } = timezoneChoices("US/Eastern", ["America/Detroit", "Europe/London"]);
  assert.deepEqual(saved, { value: "US/Eastern", label: "US/Eastern (as saved)" });
  // A zone from the long list is not repeated as "as saved".
  assert.equal(timezoneChoices("Europe/London", ["Europe/London"]).saved, null);
  assert.equal(timezoneChoices("", ["Europe/London"]).saved, null);
});

test("timezones: the runtime's own list is used when none is given, and every entry works", () => {
  const { regions } = timezoneChoices("America/Detroit");
  const all = regions.flatMap((r) => r.zones);
  assert.ok(all.length > 300, `${all.length} zones`);
  assert.ok(all.some((z) => z.value === "Europe/London" && z.label === "London"));
  for (const z of all.slice(0, 50)) assert.ok(isZone(z.value), z.value);
});

test("timezones: places read as words", () => {
  assert.equal(placeOf("America/Argentina/Buenos_Aires"), "Buenos Aires, Argentina");
  assert.equal(placeOf("America/North_Dakota/New_Salem"), "New Salem, North Dakota");
  assert.equal(placeOf("Europe/London"), "London");
  assert.equal(placeOf("UTC"), "UTC");
  assert.ok(!isZone("Eastern"));
  assert.ok(!isZone(""));
});

test("live graphs: https is kept as typed, http is kept as https and says so", () => {
  assert.deepEqual(liveLink("https://app.aroya.io/rooms/12"), { ok: true, url: "https://app.aroya.io/rooms/12", upgraded: false });
  assert.deepEqual(liveLink("  http://graphs.example.com/room-a "), { ok: true, url: "https://graphs.example.com/room-a", upgraded: true });
  assert.deepEqual(liveLink("HTTP://Graphs.example.com/A"), { ok: true, url: "https://Graphs.example.com/A", upgraded: true });
  assert.deepEqual(liveLink(""), { ok: true, url: "", upgraded: false });
});

test("live graphs: anything that is not a web address is refused", () => {
  for (const bad of ["ftp://files.example.com/x", "javascript:alert(1)", "https://", "http://", "https://exa mple.com", "graphs.example.com", "mailto:a@b.co"]) {
    assert.deepEqual(liveLink(bad), { ok: false }, bad);
  }
});

test("live graphs: the box's pattern lets through what liveLink keeps and stops what it refuses", () => {
  // The browser anchors a pattern to the whole value and compiles it with the v flag.
  const re = new RegExp(`^(?:${LIVE_LINK_PATTERN})$`, "v");
  for (const good of ["https://app.aroya.io/x", "http://graphs.example.com/room-a", "HTTPS://A.B"]) assert.ok(re.test(good), good);
  for (const bad of ["ftp://files.example.com/x", "javascript:alert(1)", "https://a b"]) assert.ok(!re.test(bad), bad);
});

const row = (platform: string, account = "", liveUrl = ""): SensorConnection => ({ platform, account, access: "", liveUrl, note: "" });

test("sensor rows: named by platform, Other by its account, a platform listed twice with its account", () => {
  const rows = [row("Aroya", "Flower A"), row("Growlink", "Main"), row("Aroya", "Veg"), row("Other", "Pulse Grow"), row("Other")];
  assert.deepEqual(
    rows.map((_, i) => rowName(rows, i)),
    ["Aroya (Flower A)", "Growlink", "Aroya (Veg)", "Pulse Grow", "the other platform"]
  );
  assert.equal(rowName([row("Aroya"), row("Aroya")], 1), "Aroya");
});

test("sensor save: one row and several read in the singular and the plural", () => {
  assert.deepEqual(savedLines({ upgraded: [], declined: [], keyOff: [] }), []);
  assert.deepEqual(savedLines({ upgraded: ["Aroya"], declined: [], keyOff: [] }), [
    "The address for Aroya now starts with https:// instead of http://. Links open here only over https, so open it below to check the graphs load.",
  ]);
  assert.deepEqual(savedLines({ upgraded: ["Aroya", "Growlink"], declined: [], keyOff: [] }), [
    "The addresses for Aroya and Growlink now start with https:// instead of http://. Links open here only over https, so open each one below to check the graphs load.",
  ]);
  assert.deepEqual(savedLines({ upgraded: [], declined: [], keyOff: ["Aroya"] }), ["The key on file for Aroya was removed."]);
  assert.deepEqual(savedLines({ upgraded: [], declined: [], keyOff: ["Aroya", "Growlink", "TrolMaster"] }), ["The keys on file for Aroya, Growlink and TrolMaster were removed."]);
});

test("sensor save: a refused address says whether the row still has the one it had", () => {
  assert.deepEqual(savedLines({ upgraded: [], declined: [{ name: "Aroya", had: true }], keyOff: [] }), [
    "The address typed for Aroya was not saved, because it is not a web address. That row keeps the address it had.",
  ]);
  assert.deepEqual(savedLines({ upgraded: [], declined: [{ name: "Growlink", had: false }], keyOff: [] }), [
    "The address typed for Growlink was not saved, because it is not a web address. That row has no address on file.",
  ]);
  assert.deepEqual(
    savedLines({
      upgraded: [],
      declined: [
        { name: "Aroya", had: true },
        { name: "Growlink", had: false },
      ],
      keyOff: [],
    }),
    ["The addresses typed for Aroya and Growlink were not saved, because they are not web addresses. Aroya keeps the address it had. Growlink has no address on file."]
  );
  assert.deepEqual(
    savedLines({
      upgraded: [],
      declined: [
        { name: "Aroya", had: true },
        { name: "Growlink", had: true },
      ],
      keyOff: [],
    }),
    ["The addresses typed for Aroya and Growlink were not saved, because they are not web addresses. Those rows keep the addresses they had."]
  );
  assert.deepEqual(
    savedLines({
      upgraded: [],
      declined: [
        { name: "Aroya", had: false },
        { name: "Growlink", had: false },
        { name: "TrolMaster", had: true },
      ],
      keyOff: [],
    }),
    ["The addresses typed for Aroya, Growlink and TrolMaster were not saved, because they are not web addresses. TrolMaster keeps the address it had. Aroya and Growlink have no address on file."]
  );
});
