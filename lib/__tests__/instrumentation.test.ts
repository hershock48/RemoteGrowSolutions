import { test } from "node:test";
import assert from "node:assert/strict";
import { onRequestError } from "../../instrumentation";

test("a failed request is logged with its code, route and facility, and nothing typed", () => {
  const lines: unknown[][] = [];
  const real = console.error;
  console.error = (...a: unknown[]) => void lines.push(a);
  try {
    const err = Object.assign(new Error("boom " + "x".repeat(400)), { digest: "12345" });
    void onRequestError(
      err,
      { path: "/f/northstar/checkin?room=room_1&note=private+words", method: "POST", headers: { cookie: "rgs_client=secret" } } as never,
      { routerKind: "App Router", routePath: "/f/[slug]/checkin", routeType: "action", renderSource: "react-server-components" } as never,
    );
    // A fault in the reporting never throws.
    void onRequestError(null as never, {} as never, {} as never);
  } finally {
    console.error = real;
  }
  assert.equal(lines.length, 2);
  assert.equal(lines[0][0], "[rgs] request failed");
  const first = JSON.parse(String(lines[0][1]));
  assert.equal(first.digest, "12345");
  assert.equal(first.route, "/f/[slug]/checkin");
  assert.equal(first.kind, "action");
  assert.equal(first.method, "POST");
  assert.equal(first.path, "/f/northstar/checkin");
  assert.equal(first.facility, "northstar");
  assert.equal(first.message.length, 300);
  const all = JSON.stringify(lines);
  assert.ok(!all.includes("private") && !all.includes("secret") && !all.includes("room_1"));
});
