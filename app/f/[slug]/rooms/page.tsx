import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/Shell";
import StatusMark from "@/components/StatusMark";
import { loadBoard } from "@/lib/board";
import { requireFacility } from "@/lib/load";
import { canSetup } from "@/lib/people";
import { nowOf, runEntries, type Reading } from "@/lib/now";
import { store } from "@/lib/store";
import { daysAgo, flowerDay, fmtShortDate } from "@/lib/dates";
import { runDays } from "@/lib/series";
import { tally } from "@/lib/tasks";
import type { Range } from "@/lib/types";

export const metadata: Metadata = { title: "Rooms" };

/**
 * Every room on one screen, in the shape of the room table on Aroya's
 * dashboard, which Jake named as the reference (2026-11-16): one row a room,
 * one column a reading, a status at the end. A number outside the room's own
 * setpoint is yellow; everything else is plain.
 *
 * Two columns are deliberately absent, by his note of 2026-11-04: runoff
 * percentage and genetics. Both live on the room's own page.
 *
 * Each value is the newest of its reading in the room's current run
 * (lib/now.ts). One older than the last day an entry was due is grey with its
 * date, and the status beside it never says "In range". On a phone the room,
 * its status and Enter data stay put at the left while the readings scroll.
 */

const outside = (v: number | undefined, r?: Range) => v !== undefined && !!r && (v < r[0] || v > r[1]);
const show = (v: number | undefined, digits?: number) => (v === undefined ? "" : digits !== undefined ? v.toFixed(digits) : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : String(Math.round(v * 10) / 10));

export default async function Rooms({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { facility, viewer, today, who } = await requireFacility(slug);
  const setup = canSetup(who, facility);
  const board = (await loadBoard(facility.id, today))!;
  const d = board.dash;
  const all = await store.rooms(facility.id);
  const archived = all.filter((r) => r.archivedAt);
  const base = `/f/${facility.slug}`;
  // Compare draws runs of flower rooms; with fewer than two it has nothing to set side by side.
  const runs = d.cycles.filter((c) => d.rooms.some((r) => r.id === c.roomId && r.kind === "flower")).length;

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Rooms</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">Every room, latest readings</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {runs >= 2 && (
            <Link href={`${base}/compare`} className="btn-ghost">
              Compare runs
            </Link>
          )}
          {setup && (
            <Link href={`${base}/rooms/new`} className="btn-primary">
              Add a room
            </Link>
          )}
        </div>
      </div>

      {/* From 768 the table fits, so the line would promise a scroll that never comes. */}
      <p className="mt-8 text-xs text-muted md:hidden">The readings scroll sideways.</p>
      <div className="relative mt-2 overflow-x-auto md:mt-8" tabIndex={0} role="region" aria-label="Rooms table, scrolls sideways on a phone">
        <table className="tbl lg:min-w-[860px]">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-ink lg:static lg:bg-transparent">
                Room
              </th>
              <th scope="col">Day</th>
              <th scope="col">Temp °F</th>
              <th scope="col">RH %</th>
              <th scope="col">VPD kPa</th>
              <th scope="col">CO₂ ppm</th>
              <th scope="col">WC %</th>
              <th scope="col">Runoff EC</th>
              <th scope="col">Tasks</th>
              <th scope="col" className="hidden lg:table-cell">
                Status
              </th>
              <th scope="col" className="hidden lg:table-cell">
                <span className="sr-only">Enter data</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {d.rooms.length === 0 && (
              <tr>
                <td colSpan={11} className="text-muted">
                  No rooms yet.
                </td>
              </tr>
            )}
            {d.rooms.map((r) => {
              const c = d.activeCycle.get(r.id);
              const now = nowOf(runEntries(r, c, d.recent.get(r.id) ?? []), today);
              const t = r.targets;
              const rb = board.rooms.find((x) => x.room.id === r.id);
              const tasks = rb ? tally(rb.today) : null;
              const state = d.states.get(r.id) ?? { tone: "none" as const, word: "" };
              const status = <StatusMark tone={state.tone} label={state.word} showLabel className="whitespace-nowrap" />;
              const cell = (v: Reading | undefined, bad: boolean, digits?: number) =>
                !v ? (
                  <td className="!text-muted">
                    <span aria-hidden="true">·</span>
                    <span className="sr-only">no reading this week</span>
                  </td>
                ) : !v.current ? (
                  <td className="whitespace-nowrap !text-muted">
                    {show(v.v, digits)}
                    <span className="block text-[11px] leading-tight">{fmtShortDate(v.day, today)}</span>
                    <span className="sr-only">, {daysAgo(v.day, today)}, too old to count</span>
                  </td>
                ) : bad ? (
                  <td className="whitespace-nowrap font-semibold !text-warn">
                    <span className="inline-flex items-center gap-1">
                      <StatusMark tone="warn" label="outside the setpoint," size={10} />
                      {show(v.v, digits)}
                    </span>
                  </td>
                ) : (
                  <td>{show(v.v, digits)}</td>
                );
              return (
                <tr key={r.id}>
                  {/* Long names wrap: a 57-character name pushed Enter data off the table at 1440. */}
                  <th scope="row" className="sticky left-0 z-10 max-w-[11rem] bg-ink !border-line/70 !py-2.5 !text-sm !font-normal !normal-case !tracking-normal sm:max-w-[16rem] lg:static lg:max-w-[18rem] lg:bg-transparent">
                    <Link href={`${base}/rooms/${r.id}`} className="font-semibold text-bone [overflow-wrap:anywhere] hover:text-flare">
                      {r.name}
                    </Link>
                    <span className="ml-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{r.kind === "mom" ? "mother" : r.kind}</span>
                    <span className="mt-1.5 block text-xs lg:hidden">{status}</span>
                    <Link href={`${base}/checkin?room=${r.id}`} className="btn-small mt-2 whitespace-nowrap lg:hidden" aria-label={`Enter data for ${r.name}`}>
                      Enter data
                    </Link>
                  </th>
                  <td className="whitespace-nowrap text-muted">{c ? `${flowerDay(c.flipDate, today) ?? 0} of ${runDays(r, c)}` : ""}</td>
                  {cell(now.tempF, outside(now.tempF?.v, t.tempF))}
                  {cell(now.rh, outside(now.rh?.v, t.rh))}
                  {cell(now.vpd, outside(now.vpd?.v, t.vpd), 2)}
                  {cell(now.co2, outside(now.co2?.v, t.co2))}
                  {cell(now.substrateWc, false)}
                  {/* A runoff handed in as the sheet photo has no number to show, and is not "no reading". */}
                  {now.sheet && !now.runoffEc?.current ? (
                    <td className="whitespace-nowrap !text-muted">
                      sheet photo
                      {!now.sheet.current && <span className="block text-[11px] leading-tight">{fmtShortDate(now.sheet.day, today)}</span>}
                      {!now.sheet.current && <span className="sr-only">, {daysAgo(now.sheet.day, today)}, too old to count</span>}
                    </td>
                  ) : (
                    cell(now.runoffEc, now.runoffEc !== undefined && t.runoffEcMax !== undefined && now.runoffEc.v > t.runoffEcMax)
                  )}
                  <td className="whitespace-nowrap text-muted">{tasks ? `${tasks.done}/${tasks.total}` : ""}</td>
                  <td className="hidden lg:table-cell">{status}</td>
                  <td className="hidden text-right lg:table-cell">
                    <Link href={`${base}/checkin?room=${r.id}`} className="btn-small whitespace-nowrap" aria-label={`Enter data for ${r.name}`}>
                      Enter data
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        The newest value of each reading in the room&apos;s current run. Yellow with a triangle is outside that room&apos;s own setpoint. Grey with a date is older than the last day an entry was due, so it does not count. A dot means no reading in the week before the room&apos;s newest entry. Sheet photo means the runoff came in on the photo of the paper sheet, which has no number to judge.
      </p>

      {archived.length > 0 && (
        <p className="mt-6 text-sm text-muted">
          Archived:{" "}
          {archived.map((r, i) => (
            <span key={r.id}>
              {i > 0 ? ", " : ""}
              <Link href={`${base}/rooms/${r.id}`} className="underline decoration-1 underline-offset-2 hover:text-flare">
                {r.name}
              </Link>
            </span>
          ))}
          .
        </p>
      )}
    </Shell>
  );
}
