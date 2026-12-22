import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/Shell";
import CheckinForm from "@/components/CheckinForm";
import Notice from "@/components/Notice";
import { loadDashboard, requireFacility } from "@/lib/load";
import { canSetup } from "@/lib/people";
import { store } from "@/lib/store";
import { addDays, flowerDay, fmtDay, fmtDayName, isISODate } from "@/lib/dates";
import { lastWeekdayBefore } from "@/lib/entry";
import { buildSchedule } from "@/lib/schedule";

export const metadata: Metadata = { title: "Enter data" };

/**
 * Data entry for one room and one day. Reached from the room, never from a
 * tab of its own. With no room in the address it asks which one; an archived
 * room says it is archived and offers the others.
 */
export default async function Entry({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<"room" | "day" | "err" | "saved", string | string[] | undefined>> }) {
  const { slug } = await params;
  // A name given twice in the address comes as a list. The first is read, as the page's script reads it.
  const sp = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as { room?: string; day?: string; err?: string; saved?: string };
  const { facility, viewer, today, who } = await requireFacility(slug);
  const d = await loadDashboard(facility, today);
  const base = `/f/${facility.slug}`;
  const room = sp.room ? d.rooms.find((r) => r.id === sp.room) : undefined;
  // The dashboard leaves archived rooms out, so one asked for by name is looked up on its own.
  const shelved = sp.room && !room ? await store.room(sp.room) : null;
  const archived = shelved && shelved.facilityId === facility.id && shelved.archivedAt ? shelved : null;
  const day = isISODate(sp.day ?? "") && sp.day! <= today ? sp.day! : today;

  if (!room) {
    return (
      <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms" openToday={false}>
        <p className="eyebrow">Enter data</p>
        <h1 className="mt-2 text-3xl sm:text-4xl">Which room?</h1>
        {sp.err === "room" && (
          <Notice tone="error" className="mt-5 max-w-3xl">
            That room is not on this facility. Nothing was saved.
          </Notice>
        )}
        {archived && (
          <Notice tone="info" className="mt-5 max-w-3xl">
            <p>{archived.name} is archived, so it takes no new entries. Its history stays on its room page. To enter data for it again, untick Archive on its room profile.</p>
            <p className="mt-3 flex flex-wrap gap-3">
              <Link href={`${base}/rooms/${archived.id}`} className="btn-small hit">
                Open {archived.name}
              </Link>
              {canSetup(who, facility) && (
                <Link href={`${base}/rooms/${archived.id}/edit`} className="btn-small hit">
                  Room profile
                </Link>
              )}
            </p>
          </Notice>
        )}
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {d.rooms.map((r) => {
            const c = d.activeCycle.get(r.id);
            const latest = d.recent.get(r.id)?.[0];
            return (
              <li key={r.id}>
                <Link href={`${base}/checkin?room=${r.id}`} className="card block p-5 hover:border-flare">
                  <p className="font-display text-lg font-bold text-bone">{r.name}</p>
                  <p className="mt-1 text-sm text-muted">
                    {c ? `${c.genetic || "run"}, day ${flowerDay(c.flipDate, today) ?? 0}` : r.kind === "flower" ? "no active run" : r.kind === "mom" ? "mother" : r.kind}
                    {latest ? ` · last entry ${fmtDay(latest.day)}` : " · no entries yet"}
                  </p>
                </Link>
              </li>
            );
          })}
          {d.rooms.length === 0 && (
            <li className="text-muted">
              No rooms yet.{" "}
              <Link href={`${base}/rooms/new`} className="text-flare underline decoration-1 underline-offset-2">
                Add one
              </Link>
              .
            </li>
          )}
        </ul>
      </Shell>
    );
  }

  const existing = (await store.checkinForDay(room.id, day)) ?? undefined;
  const cycle = d.activeCycle.get(room.id);
  const built = buildSchedule(room.schedule, room.emittersPerPlant, room.emitterGph, room.containerGal);
  const dof = cycle ? (flowerDay(cycle.flipDate, day) ?? undefined) : undefined;
  const previous = d.recent.get(room.id)?.find((c) => c.day < day);
  // Entries are due on weekdays, so on a Monday the day before is Friday's.
  const before = lastWeekdayBefore(today);

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms" openToday={false}>
      <p className="eyebrow">
        <Link href={`${base}/rooms/${room.id}`} className="hit underline decoration-1 underline-offset-2 hover:text-bone">
          {room.name}
        </Link>{" "}
        · enter data
      </p>
      <h1 className="mt-2 text-3xl sm:text-4xl">
        {dof ? `Day ${dof}` : room.name}
        <span className="ml-3 text-lg font-semibold text-muted">{fmtDay(day, { weekday: "long", month: "short", day: "numeric" })}</span>
      </h1>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
        <span>{existing ? "This day already has an entry, and the boxes show what is saved. Change a box to correct it. Empty a box to take that reading out." : "Nothing entered for this day yet."}</span>
        {/* Keyed by the day, so a move to another day draws the box with that day in it. */}
        <form key={day} method="get" className="flex items-center gap-2">
          <input type="hidden" name="room" value={room.id} />
          <label htmlFor="pick-day" className="sr-only">
            Enter data for another day
          </label>
          <input id="pick-day" name="day" type="date" className="field !min-h-[40px] !w-auto !py-1.5" defaultValue={day} max={today} />
          <button type="submit" className="btn-small hit">
            Change day
          </button>
        </form>
        {day !== today && (
          <Link href={`${base}/checkin?room=${room.id}`} className="hit font-semibold text-flare hover:underline">
            Back to today
          </Link>
        )}
        {day === today && (
          <Link href={`${base}/checkin?room=${room.id}&day=${before}`} className="hit font-semibold text-flare hover:underline">
            {before === addDays(today, -1) ? "Yesterday" : fmtDay(before, { weekday: "long", month: "short", day: "numeric" })}
          </Link>
        )}
      </div>

      <div className="mt-6">
        <CheckinForm
          key={`${room.id}-${day}`}
          slug={facility.slug}
          room={room}
          day={day}
          dayLabel={fmtDayName(day, today)}
          existing={existing}
          previous={previous}
          previousLabel={previous ? fmtDayName(previous.day, today) : undefined}
          dayOfFlower={dof}
          photos={!!process.env.BLOB_READ_WRITE_TOKEN}
          scheduleMl={built.dailyMl}
          feeds={built.feeds}
          guideHref={`${base}/guide`}
          roomHref={`${base}/rooms/${room.id}`}
          err={sp.err}
          saved={sp.saved}
        />
      </div>
    </Shell>
  );
}
