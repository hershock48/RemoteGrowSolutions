import { reviewEntry } from "@/app/f/actions";
import { fmtDayName, fmtStamp } from "@/lib/dates";
import { changedSince, reviewStatus } from "@/lib/review";
import type { CalEvent, Checkin } from "@/lib/types";
import OnceToken from "./OnceToken";
import StatusMark from "./StatusMark";
import SubmitButton from "./SubmitButton";

/**
 * Where an entry stands with the consultant, in one line under its heading
 * (lib/review.ts). Both sides read the same line: the grower sees that the
 * entry was looked at and what came of it, and the consultant sees what is
 * still his to do. An entry the consultant typed himself says nothing.
 */
export function ReviewLine({ c, action, viewer, timezone, today }: { c: Checkin; action?: CalEvent | null; viewer: "rgs" | "client"; timezone: string; today: string }) {
  const r = c.review;
  if (!r && c.submittedBy === "rgs") return null;
  const status = reviewStatus(c, action);
  const mine = viewer === "rgs";
  const note = r?.note ? <span className="text-bone"> Note: {r.note}</span> : null;
  let tone: "ok" | "warn" | "none" = "none";
  let words: React.ReactNode;
  if (status === "unreviewed") {
    tone = mine ? "warn" : "none";
    words = r && changedSince(c) ? (mine ? `Unreviewed. The grower changed it after it was reviewed ${fmtStamp(r.at, timezone)}.` : "Changed since your consultant reviewed it, so it is back in the queue.") : mine ? "Unreviewed." : "Not reviewed by your consultant yet.";
  } else if (status === "reviewed") {
    tone = "ok";
    words = (
      <>
        Reviewed{mine ? "" : " by your consultant"} {fmtStamp(r!.at, timezone)}.{note}
      </>
    );
  } else if (status === "action") {
    tone = "warn";
    words = (
      <>
        Action assigned: <span className="font-semibold text-bone">{action!.title}</span>, due {fmtDayName(action!.date, today)}. {mine ? "Waiting on the grower." : "Tick it done under Tasks when it is."}
        {note}
      </>
    );
  } else {
    tone = "ok";
    words = (
      <>
        Resolved: <span className="font-semibold text-bone">{action!.title}</span>, done {fmtStamp(action!.doneAt!, timezone)}.{note}
      </>
    );
  }
  return (
    <p className="mt-2 flex items-start gap-2 text-[13px] leading-5 text-muted">
      <StatusMark tone={tone} label="" className="mt-1 shrink-0" />
      <span className="min-w-0">{words}</span>
    </p>
  );
}

/**
 * The consultant's form under an entry: mark it reviewed, with a note if he
 * has one, and an action for the grower if the entry calls for one. The
 * action becomes a calendar item for the entry's room, due the day he picks.
 * On an entry already reviewed the form waits behind one line.
 */
export function ReviewForm({ c, action, slug, back, today }: { c: Checkin; action?: CalEvent | null; slug: string; back: string; today: string }) {
  const status = reviewStatus(c, action);
  const form = (
    <form action={reviewEntry} className="mt-3 space-y-3">
      <OnceToken />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="back" value={back} />
      <div>
        <label className="label" htmlFor={`rv-note-${c.id}`}>
          Note to the grower <span className="font-normal text-muted">(optional)</span>
        </label>
        <input id={`rv-note-${c.id}`} name="note" className="field" maxLength={300} defaultValue={c.review?.note ?? ""} autoComplete="off" />
      </div>
      <details>
        <summary className="hit inline-block cursor-pointer py-1 text-sm font-semibold text-flare hover:underline">Assign the grower an action</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-[1fr_auto]">
          <div>
            <label className="label" htmlFor={`rv-act-${c.id}`}>
              What to do
            </label>
            <input id={`rv-act-${c.id}`} name="action" className="field" maxLength={120} placeholder="Cup test on six plants in zone 3" autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor={`rv-due-${c.id}`}>
              Due
            </label>
            <input id={`rv-due-${c.id}`} name="due" type="date" className="field" defaultValue={today} min={today} />
          </div>
        </div>
      </details>
      <SubmitButton className="btn-small" pendingText="Saving…">
        {status === "unreviewed" ? "Mark reviewed" : "Save the review"}
      </SubmitButton>
    </form>
  );
  if (status === "unreviewed") return <div className="mt-3 border-t border-line/60 pt-1 print:hidden">{form}</div>;
  return (
    <details className="mt-3 border-t border-line/60 pt-2 print:hidden">
      <summary className="hit inline-block cursor-pointer py-1 text-xs font-semibold text-muted hover:text-bone">Add a note or an action</summary>
      {form}
    </details>
  );
}
