import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { cache } from "react";
import Shell from "@/components/Shell";
import KeepTyped from "@/components/KeepTyped";
import Notice from "@/components/Notice";
import OnceToken from "@/components/OnceToken";
import StatusMark from "@/components/StatusMark";
import SubmitButton from "@/components/SubmitButton";
import { saveCall } from "@/app/f/actions";
import { actionLine } from "@/lib/calls";
import { addDays, daysAgo, fmtDayName, isISODate } from "@/lib/dates";
import { loadDashboard, requireFacility } from "@/lib/load";
import { namesRoom } from "@/lib/roomtag";
import { timeline } from "@/lib/series";
import { store } from "@/lib/store";
import type { CalEvent, CallNote, Facility } from "@/lib/types";

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ edit?: string; err?: string; event?: string }> };

// One gate per request, shared by the title and the page.
const access = cache(requireFacility);

export async function generateMetadata({ params, searchParams }: Params): Promise<Metadata> {
  const { facility, viewer } = await access((await params).slug);
  if (viewer !== "rgs") return { title: "Call notes" };
  return { title: `${(await searchParams).edit ? "Change a call note" : "Write up a call"} · ${facility.name}` };
}

export default async function NewCall({ params, searchParams }: Params) {
  const { slug } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await access(slug);
  if (viewer !== "rgs") redirect(`/f/${facility.slug}/notes`);
  const base = `/f/${facility.slug}`;
  const existing = sp.edit ? await store.call(sp.edit) : null;
  if (existing && existing.facilityId !== facility.id) redirect(`${base}/notes`);
  // Started from a Call item on the calendar: the write-up is for that call.
  // Only a call that has happened, as the calendar offers it (saveCall checks the same).
  const fromEvent = !existing && sp.event ? await store.event(sp.event) : null;
  const forCall = fromEvent && fromEvent.facilityId === facility.id && fromEvent.kind === "call" && isISODate(fromEvent.date) && fromEvent.date <= today ? fromEvent : null;
  const heldOn = existing?.heldOn ?? forCall?.date ?? today;
  const actionsText = existing?.actions.map((a) => actionLine(a, existing.heldOn)).join("\n") ?? "";
  const delivered = !!existing?.approvedAt;

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/notes">
      <Link href={`${base}/notes`} className="hit inline-block py-1 text-sm text-muted hover:text-flare">
        All call notes
      </Link>
      <p className="eyebrow mt-4">
        {existing ? "Change a call note" : "New call note"} · {facility.name}
      </p>
      <h1 className="mt-2 text-3xl sm:text-4xl">{existing ? `The call of ${fmtDayName(existing.heldOn, today)}` : "Write up the call"}</h1>
      {forCall && (
        <p className="mt-2 text-[15px] text-bone">
          This write-up is for &quot;{forCall.title}&quot; on {fmtDayName(forCall.date, today)}. {forCall.doneAt ? "It is ticked on the calendar already." : "Saving ticks it on the calendar."}
        </p>
      )}
      <p className="mt-3 max-w-2xl text-[15px] text-muted">
        Two versions from one call. The internal record is yours: reasoning, data references, decision history. The client
        summary is theirs to keep. {delivered ? "This one is delivered, so the grower reads what you save here straight away." : "The grower sees nothing until you deliver it."}
      </p>

      {!existing && <Context facility={facility} today={today} base={base} />}

      <form action={saveCall} className="mt-8 space-y-6">
        <KeepTyped id={`${facility.slug}:call:${existing?.id ?? "new"}`} />
        <OnceToken />
        <input type="hidden" name="slug" value={facility.slug} />
        {existing && <input type="hidden" name="id" value={existing.id} />}
        {forCall && <input type="hidden" name="event" value={forCall.id} />}
        <div className="max-w-xs">
          <label className="label" htmlFor="heldOn">
            Call held on
          </label>
          <input id="heldOn" name="heldOn" type="date" className="field" defaultValue={heldOn} max={today} required aria-invalid={sp.err === "date" || undefined} aria-describedby={sp.err === "date" ? "heldOn-err" : undefined} />
        </div>
        {sp.err === "date" && (
          <div id="heldOn-err">
            <Notice tone="error">The call needs the day it was held, today or earlier.</Notice>
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <label className="label" htmlFor="internal">
              Internal record
            </label>
            <textarea id="internal" name="internal" className="field min-h-[300px]" defaultValue={existing?.internal ?? ""} placeholder={"Week behind as discussed, the numbers that drove each recommendation, what was ruled out and why."} />
          </div>
          <div>
            <label className="label" htmlFor="client">
              Client summary
            </label>
            <textarea id="client" name="client" className="field min-h-[300px]" defaultValue={existing?.client ?? ""} placeholder={"Week behind. Recommendations. What to watch next week."} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="actions">
            Action items
          </label>
          <textarea id="actions" name="actions" className="field min-h-[140px]" defaultValue={actionsText} aria-describedby="actions-hint" placeholder={"grower: verify emitter delivery rates on Flower 02 by Dec 3\nconsultant: review the substrate EC trend by Friday"} />
          <span id="actions-hint" className="hint">
            One item per line, starting with grower: or consultant:. A line with a date (by Dec 3, by 12/3, by Friday) goes on
            the calendar {delivered ? "and changes there when you save." : "when you deliver the summary."} Name a room and the item goes under that room.
          </span>
        </div>
        <div className="flex flex-wrap gap-3">
          {delivered ? (
            <SubmitButton>Save</SubmitButton>
          ) : (
            <>
              <SubmitButton className="btn-ghost">Save without delivering</SubmitButton>
              <SubmitButton name="approve" value="yes" pendingText="Delivering…">
                Save and deliver the client summary
              </SubmitButton>
            </>
          )}
        </div>
      </form>
    </Shell>
  );
}

/**
 * What the call was about, beside the form: every flower room with where its
 * run stands and what is flagged, the last call's items and whether they got
 * done, and what is open on the calendar. Read only; nothing here fills the
 * form, since an item typed again would go on the calendar a second time.
 */
async function Context({ facility, today, base }: { facility: Facility; today: string; base: string }) {
  const [d, calls, open] = await Promise.all([loadDashboard(facility, today), store.calls(facility.id), store.openEventsBefore(facility.id, addDays(today, 8))]);
  // Newest call by the day it was held; the store sorts by week only.
  const last: CallNote | undefined = [...calls].sort((a, b) => b.heldOn.localeCompare(a.heldOn) || b.createdAt - a.createdAt)[0];
  const lastEvents = last ? await store.callEvents(facility.id, last.id) : [];
  const flower = d.rooms.filter((r) => r.kind === "flower");
  const items = open.filter((e) => e.kind !== "flip" && e.kind !== "harvest").sort((a, b) => a.date.localeCompare(b.date));
  const roomName = (id?: string) => (id ? (d.rooms.find((r) => r.id === id)?.name ?? "") : "");
  const shown = items.slice(0, 8);

  return (
    <section aria-label="Before you write" className="mt-6 grid gap-4 lg:grid-cols-3">
      <div className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted">Rooms</h2>
        {flower.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No flower rooms yet.</p>
        ) : (
          <ul className="mt-2 space-y-2.5 text-sm">
            {flower.map((room) => {
              const cycle = d.activeCycle.get(room.id);
              const flags = d.flags.filter((f) => f.roomId === room.id && f.severity !== "info");
              const tone = !cycle ? "none" : flags.some((f) => f.severity === "missing") ? "miss" : flags.length ? "warn" : "ok";
              // The words Home and Rooms use. A task past due needs a look too, but it is not a reading out of range.
              const label = !cycle ? "No run" : tone === "miss" ? "Entries missing" : tone === "warn" ? (flags.some((f) => f.code !== "overdue") ? "Out of range" : "Task overdue") : "In range";
              const t = cycle ? timeline(room, cycle, today) : null;
              return (
                <li key={room.id}>
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <StatusMark tone={tone} label={label} className="self-center" />
                    <Link href={`${base}/rooms/${room.id}`} className="hit font-semibold text-bone hover:text-flare">
                      {room.name}
                    </Link>
                    <span className="text-muted">{cycle && t ? `${cycle.genetic || "run"}, day ${t.day} of ${t.total}` : "no run on"}</span>
                  </div>
                  {flags.length > 0 && (
                    <ul className="mt-1 space-y-0.5 pl-5 text-[13px] text-muted">
                      {flags.map((f, i) => (
                        <li key={i}>{f.text}</li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted">{last ? `Last call, ${fmtDayName(last.heldOn, today)}` : "Last call"}</h2>
        {!last ? (
          <p className="mt-2 text-sm text-muted">This is the first call written up.</p>
        ) : last.actions.length === 0 ? (
          <p className="mt-2 text-sm text-muted">It had no action items.</p>
        ) : (
          <ul className="mt-2 space-y-2 text-sm">
            {last.actions.map((a, i) => {
              const ev = (a.eventId && lastEvents.find((e) => e.id === a.eventId)) || lastEvents.find((e) => !e.callId && e.title.trim().toLowerCase() === a.text.trim().toLowerCase() && e.date === a.due);
              const state = itemState(a.due, ev || undefined, !!last.approvedAt, today);
              return (
                <li key={i} className="flex gap-2">
                  <StatusMark tone={state.tone} label="" className="mt-1 self-start" />
                  <span>
                    <span className="text-bone">{a.text}</span> <span className="text-muted">({a.owner === "rgs" ? "consultant" : "grower"}). {state.words}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="card p-4">
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted">Open on the calendar</h2>
        {items.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nothing open in the next week.</p>
        ) : (
          <ul className="mt-2 space-y-1.5 text-sm">
            {shown.map((e) => {
              const room = roomName(e.roomId);
              return (
                <li key={e.id}>
                  <span className={e.date < today ? "font-semibold text-miss" : "text-muted"}>
                    {fmtDayName(e.date, today)}
                    {e.date < today ? ", past due" : ""}
                  </span>{" "}
                  <span className="text-bone">{e.title}</span>
                  <span className="text-muted">
                    {room && !namesRoom(e.title, room) ? `, ${room}` : ""} ({e.owner === "rgs" ? "consultant" : "grower"})
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <Link href={`${base}/calendar`} className="hit mt-3 inline-block text-xs font-semibold text-flare hover:underline">
          {items.length > shown.length ? `${items.length - shown.length} more on the calendar` : "Open the calendar"}
        </Link>
      </div>
    </section>
  );
}

/** Where a past item stands, in words: done, open and when, or why it is not on the calendar. */
function itemState(due: string | undefined, ev: CalEvent | undefined, delivered: boolean, today: string): { tone: "ok" | "miss" | "none"; words: string } {
  if (ev?.doneAt) return { tone: "ok", words: "Done." };
  if (ev) return ev.date < today ? { tone: "miss", words: `Open, due ${daysAgo(ev.date, today)}.` } : { tone: "none", words: `Open, due ${fmtDayName(ev.date, today)}.` };
  if (!due) return { tone: "none", words: "No date, so it is not on the calendar." };
  return { tone: "none", words: delivered ? "Not on the calendar." : "Goes on the calendar when that note is delivered." };
}
