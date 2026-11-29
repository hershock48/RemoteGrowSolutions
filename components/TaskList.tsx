import Link from "next/link";
import { toggleTask } from "@/app/f/actions";
import FocusFromHash from "@/components/FocusFromHash";
import StatusMark from "@/components/StatusMark";
import SubmitButton from "@/components/SubmitButton";
import { fmtDay, fmtDayName, weekdayShort } from "@/lib/dates";
import type { DayColumn } from "@/lib/board";
import { tally, type TaskState } from "@/lib/tasks";

/**
 * The checklist, in the shape of the laminated sheet it came from: a list for
 * today, and the week as columns of marks. A mark fills by itself when the
 * information it asks for has been entered; anything can be ticked by hand,
 * today or on any earlier day of the week.
 *
 * `interactive` is the room page's version, where each line is a tick box.
 * The overview's cards pass false and get status marks only: a box drawn like
 * the room page's that did nothing when tapped was taken for a broken button.
 *
 * A tick shows only on a done line. Drawn in a see-through colour on an open
 * one, it came back in a Windows contrast theme, where every colour becomes
 * the text colour, and every open line read as ticked.
 */

const mark = (done: boolean) => (done ? "border-ok bg-ok text-ink" : "border-edge");

/** A tick box's id, which its form's landing address names, so the page comes back to the box that was pressed (components/FocusFromHash). */
const boxId = (taskId: string, day?: string) => `tick-${taskId.replace(/[^\w-]/g, "")}${day ? `-${day}` : ""}`;

/**
 * One tick box: a form that posts the state wanted, so a press sent twice
 * lands where it was meant to instead of undoing itself. The save lands back
 * on the box, 40% of the way down the screen, so the rows around it and
 * usually the day headers stay in view.
 */
function Tick({ id, slug, roomId, taskId, day, back, done, disabled, label, className, children }: { id: string; slug: string; roomId: string; taskId: string; day: string; back: string; done: boolean; disabled?: boolean; label: string; className: string; children: React.ReactNode }) {
  return (
    <form action={toggleTask} className="flex">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="roomId" value={roomId} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="day" value={day} />
      <input type="hidden" name="back" value={`${back.split("#")[0]}#${id}`} />
      <input type="hidden" name="done" value={done ? "0" : "1"} />
      <SubmitButton id={id} disabled={disabled} aria-pressed={done} aria-label={label} pendingText="…" className={`scroll-mt-[40vh] ${className}`}>
        {children}
      </SubmitButton>
    </form>
  );
}

export function TodayList({
  states,
  slug,
  roomId,
  day,
  back,
  entryHref,
  interactive = true,
  dense = false,
}: {
  states: TaskState[];
  slug: string;
  roomId: string;
  day: string;
  back: string;
  entryHref: string;
  interactive?: boolean;
  dense?: boolean;
}) {
  if (!states.length) return <p className="text-sm text-muted">Nothing on the list today.</p>;
  return (
    <ul className={dense ? "space-y-1" : "divide-y divide-line"}>
      {interactive && <FocusFromHash />}
      {states.map((s) => {
        const auto = s.task.auto !== "none";
        return (
          // In two columns a line never breaks across them.
          <li key={s.task.id} className={`flex items-start gap-3 ${dense ? "break-inside-avoid text-[13px]" : "py-2.5 text-[15px]"}`}>
            {interactive ? (
              <Tick
                id={boxId(s.task.id)}
                slug={slug}
                roomId={roomId}
                taskId={s.task.id}
                day={day}
                back={back}
                done={s.done}
                disabled={s.how === "auto"}
                // The name is the line; whether it is done is aria-pressed's to say.
                label={s.task.title}
                className={`hit flex h-6 w-6 shrink-0 items-center justify-center rounded border text-sm font-bold ${mark(s.done)} ${s.how === "auto" ? "" : "hover:border-flare"}`}
              >
                {s.done ? "✓" : ""}
              </Tick>
            ) : (
              <StatusMark tone={s.done ? "ok" : "none"} label="" className="mt-[3px]" />
            )}
            <span className={`min-w-0 flex-1 ${s.done ? "text-muted" : "text-bone"}`}>
              {s.task.title}
              {!interactive && <span className="sr-only">{s.done ? ", done" : ", not done"}</span>}
              {s.hint && <span className={`ml-2 text-xs ${s.done ? "text-muted" : "text-warn"}`}>{s.hint}</span>}
              {s.task.cadence === "weekly" && <span className="ml-2 text-xs text-muted">this week</span>}
            </span>
            {interactive && auto && !s.done && s.task.auto !== "assigned" && (
              <Link href={entryHref} className="shrink-0 text-xs font-semibold text-flare hover:underline">
                Enter
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The week, as the sheet draws it: one column a day, one row a task. With
 * `slug`, `roomId` and `back` every past day's box is a tick box too, so a
 * line ticked by hand can be caught up later in the week. Its name carries
 * the day. A line that ticked itself from the entry stays as it is.
 *
 * On a phone the day columns are 28px with the weekday alone, so the whole
 * week fits beside the titles at 320 and nothing hides off the edge.
 */
export function WeekGrid({ week, today, slug, roomId, back }: { week: DayColumn[]; today: string; slug?: string; roomId?: string; back?: string }) {
  const days = week.filter((c) => c.states.length > 0);
  if (!days.length) return null;
  // Every task due on any day of the week, in list order. A custom list can mix
  // "every day" with "Monday to Friday", so no single day carries all the rows.
  const rows = days.flatMap((c) => c.states.map((s) => s.task)).filter((t, i, all) => all.findIndex((x) => x.id === t.id) === i);
  return (
    <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label="The week's checklist">
      {slug && roomId && back && <FocusFromHash />}
      <table className="w-full text-left text-[13px] sm:min-w-[460px]">
        <thead>
          <tr>
            <th scope="col" className="border-b border-line py-2 pr-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:pr-3">
              Required action
            </th>
            {days.map((c) => (
              <th key={c.day} scope="col" className={`w-7 border-b border-line px-0 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.1em] sm:w-auto sm:px-1 ${c.day === today ? "text-flare" : "text-muted"}`}>
                <span className="sr-only">{fmtDayName(c.day, today)}</span>
                <span aria-hidden="true" className="block sm:hidden">
                  {weekdayShort(c.day).slice(0, 2)}
                </span>
                <span aria-hidden="true" className="hidden sm:block">
                  {weekdayShort(c.day)}
                </span>
                <span aria-hidden="true" className="hidden font-normal normal-case tracking-normal sm:block">
                  {Number(c.day.slice(8))}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((task) => (
            <tr key={task.id}>
              <th scope="row" className="border-b border-line/60 py-1 pr-2 font-normal text-bone/90 sm:pr-3">
                {task.title}
              </th>
              {days.map((c) => {
                const s = c.states.find((x) => x.task.id === task.id);
                // Not due that day: an empty cell, never a missed one.
                if (!s) return <td key={c.day} className="border-b border-line/60 px-0 py-1 sm:px-1" />;
                const open = c.future || c.before;
                const cls = c.future ? "border-line" : c.before ? "border-dashed border-line" : s.done ? "border-ok bg-ok text-ink" : c.day === today ? "border-edge" : "border-miss/70";
                const state = c.future ? "not yet due" : c.before ? "before the run started" : s.done ? (s.how === "auto" ? "done, from what was entered" : "done") : c.day === today ? "open" : "not done";
                const square = (
                  <span className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border text-[9px] font-bold leading-none ${cls}`} aria-hidden="true">
                    {s.done && !open ? "✓" : ""}
                  </span>
                );
                return (
                  <td key={c.day} className="border-b border-line/60 px-0 py-1 text-center sm:px-1">
                    {slug && roomId && back && !open && s.how !== "auto" ? (
                      // 40px tall on a phone, where the day columns are 28px wide and
                      // a 24px box was easy to miss.
                      <Tick
                        id={boxId(task.id, c.day)}
                        slug={slug}
                        roomId={roomId}
                        taskId={task.id}
                        day={c.day}
                        back={back}
                        done={s.done}
                        label={`${task.title}, ${fmtDayName(c.day, today)}`}
                        className="mx-auto flex h-10 w-6 items-center justify-center rounded hover:bg-ink-raised sm:h-6"
                      >
                        {square}
                      </Tick>
                    ) : (
                      <>
                        {square}
                        <span className="sr-only">
                          {fmtDayName(c.day, today)}: {state}
                        </span>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A strip of the week for a card: one square a weekday, the day of the month
 * under its name. A done day is filled; a day partly done has a bar along its
 * foot, as long as the share done; a weekday that ended with no entry is
 * missed, the same rule the flags use, whatever was ticked by hand; days
 * before the run and days to come are plain. The "assigned" line ticks
 * itself when nothing is open, so on its own it does not make today partly done.
 */
export function WeekStrip({ week, today }: { week: DayColumn[]; today: string }) {
  const days = week.filter((c) => c.states.length > 0);
  return (
    <ol className="flex gap-1.5" aria-label="This week's checklist by day">
      {days.map((c) => {
        const { done, total } = tally(c.states);
        const worked = c.states.filter((s) => s.done && !(s.task.auto === "assigned" && s.how === "auto")).length;
        const past = c.day < today;
        const kind = c.future || c.before ? "plain" : done === total ? "done" : past ? (c.entry ? "part" : "missed") : worked > 0 ? "part" : "open";
        const cls = {
          plain: "border-line text-muted",
          done: "border-ok bg-ok text-ink forced-colors:border-2",
          part: "border-warn text-warn",
          missed: "border-miss/70 text-miss forced-colors:border-dashed",
          open: "border-edge text-muted",
        }[kind];
        const said = `${fmtDay(c.day, { weekday: "long", month: "short", day: "numeric" })}: ${c.future ? "not yet due" : c.before ? "before the run started" : kind === "missed" ? `missed, nothing entered${worked ? `, ${worked} of ${total} ticked` : ""}` : `${done} of ${total} done`}`;
        return (
          <li key={c.day} title={said} className={`relative flex h-9 w-9 flex-col items-center justify-center rounded border text-[10px] font-semibold leading-none ${cls} ${c.day === today ? "ring-1 ring-flare ring-offset-1 ring-offset-ink-panel" : ""}`}>
            <span aria-hidden="true">{weekdayShort(c.day).slice(0, 2)}</span>
            <span aria-hidden="true" className="mt-0.5 font-normal">
              {Number(c.day.slice(8))}
            </span>
            {kind === "part" && total > 0 && <span aria-hidden="true" className="absolute bottom-[3px] left-[3px] h-[3px] rounded-full bg-warn forced-colors:bg-[color:CanvasText]" style={{ width: `calc((100% - 6px) * ${(done / total).toFixed(3)})` }} />}
            <span className="sr-only">{said}</span>
          </li>
        );
      })}
    </ol>
  );
}
