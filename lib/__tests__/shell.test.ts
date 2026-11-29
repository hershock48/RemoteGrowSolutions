import { test } from "node:test";
import assert from "node:assert/strict";
import { openByRoom, planOf } from "../plan";
import manifest from "../../app/manifest";
import type { CalEvent, Cycle, Room } from "../types";

/**
 * The shell of 2026-11-28: what the dashboard and the open-today line read
 * the rooms, runs and open items from, the line itself, and the home-screen
 * app's manifest.
 */

const room = (id: string, extra: Partial<Room> = {}) => ({ id, facilityId: "f1", name: id, kind: "flower", ...extra }) as Room;
const cycle = (id: string, roomId: string, status: Cycle["status"], createdAt: number) => ({ id, facilityId: "f1", roomId, status, createdAt, flipDate: "2026-11-02", genetic: "" }) as Cycle;
const item = (id: string, date: string) => ({ id, facilityId: "f1", date, title: id, kind: "task", owner: "client", source: "manual", createdBy: "rgs", createdAt: 0 }) as CalEvent;

test("plan: archived rooms are left out, in the store's order", () => {
  const p = planOf([room("r1"), room("r2", { archivedAt: 5 } as Partial<Room>), room("r3")], [], [], []);
  assert.deepEqual(p.rooms.map((r) => r.id), ["r1", "r3"]);
});

test("plan: each room shows its newest active run, and a finished run is not one", () => {
  // store.cycles returns newest first.
  const cycles = [cycle("c3", "r1", "active", 30), cycle("c2", "r1", "active", 20), cycle("c1", "r2", "harvested", 10)];
  const p = planOf([room("r1"), room("r2")], cycles, [], []);
  assert.equal(p.activeCycle.get("r1")?.id, "c3");
  assert.equal(p.activeCycle.has("r2"), false);
  assert.equal(p.cycles.length, 3);
});

test("plan: items open from before the week come first, and one in both lists is listed once", () => {
  const late = item("e1", "2026-11-20");
  const p = planOf([], [], [late], [item("e2", "2026-11-24"), late, item("e3", "2026-11-25")]);
  assert.deepEqual(p.events.map((e) => e.id), ["e1", "e2", "e3"]);
});

test("open-today line: each room with lines open today, in order, and the sum", () => {
  const rooms = [
    { room: { id: "a", name: "Flower 01" }, today: [{ done: true }, { done: false }, { done: false }] },
    { room: { id: "b", name: "Flower 02" }, today: [{ done: true }] },
    { room: { id: "c", name: "Flower 03" }, today: [{ done: false }] },
  ];
  assert.deepEqual(openByRoom(rooms), {
    open: [
      { id: "a", name: "Flower 01", n: 2 },
      { id: "c", name: "Flower 03", n: 1 },
    ],
    total: 3,
  });
  assert.deepEqual(openByRoom([]), { open: [], total: 0 });
});

// The sign-in page (app/login/page.tsx) sends a grower who is still signed in on
// to the facility. That is its work, not the manifest's, so this checks only the manifest.
test("home-screen app: opens standalone at the sign-in page", () => {
  const m = manifest();
  assert.equal(m.display, "standalone");
  assert.equal(m.start_url, "/login");
  assert.equal(m.scope, "/");
  assert.equal(m.theme_color, "#060403");
  assert.equal(m.background_color, "#060403");
  assert.ok(m.short_name && m.name);
});

test("home-screen app: every icon states its size, with the two PNG sizes Android asks for and a maskable one", () => {
  const icons = manifest().icons ?? [];
  assert.ok(icons.every((i) => i.sizes && i.type));
  for (const size of ["192x192", "512x512"]) assert.ok(icons.some((i) => i.sizes === size && i.type === "image/png" && i.purpose === "any"), size);
  assert.ok(icons.some((i) => i.purpose === "maskable"));
});
