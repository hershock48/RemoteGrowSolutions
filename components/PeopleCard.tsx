import Link from "next/link";
import { addPerson, changePerson, setSharedPasscode } from "@/app/f/actions";
import { fmtStamp } from "@/lib/dates";
import { hasLead, MAX_PEOPLE, people, PERSON_PASSCODE_MIN, PERSON_PROBLEM, sharedOn, type PersonProblem, type Who } from "@/lib/people";
import type { Facility } from "@/lib/types";
import Notice from "./Notice";
import OnceToken from "./OnceToken";
import SubmitButton from "./SubmitButton";

const SAVED: Record<string, string> = {
  person: "Added. Tell them their passcode in person: it is not shown again.",
  first: "Added, and you are signed in as them now. From here the shared passcode does the daily work only.",
  removed: "Removed. Their sign-in stopped working.",
  role: "Role changed.",
  passcode: "Passcode changed. Their old one stopped working.",
  sharedoff: "The shared passcode is off. Only the people listed sign in now.",
  sharedon: "The shared passcode is back on.",
};

/**
 * The people at a facility (lib/people.ts), on the profile: who has a sign-in
 * of their own, what each may change, and whether the shared passcode still
 * opens the door. Drawn for a lead and for the consultant; the crew never
 * reaches the profile. Only names, roles and dates are drawn. A passcode is
 * typed here by whoever sets it and is kept as a hash.
 */
export default function PeopleCard({ facility: f, who, saved, problem }: { facility: Facility; who: Who; saved?: string; problem?: string }) {
  const list = people(f);
  const me = who.viewer === "client" ? who.person?.id : undefined;
  const base = `/f/${f.slug}`;
  const refusal = problem && Object.hasOwn(PERSON_PROBLEM, problem) ? PERSON_PROBLEM[problem as PersonProblem] : null;
  const done = saved && Object.hasOwn(SAVED, saved) ? SAVED[saved] : null;
  const shared = sharedOn(f);
  // Turning it off is for somebody signed in by name, or the consultant: nobody turns it off under themselves.
  const mayTurnOff = hasLead(f) && (who.viewer === "rgs" || !!who.person);
  return (
    <section id="people" className="card mt-8 scroll-mt-28 p-6">
      <p className="eyebrow">People</p>
      <h2 className="mt-2 text-xl text-bone">Who signs in, and what they can change</h2>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Each person signs in with the facility&apos;s name and a passcode of their own, so an entry says who typed it and the history says who changed what. A lead changes the setup and the people. The crew does the daily work: entries, tasks and
        uploads.
      </p>
      {done && <Notice className="mt-4">{done}</Notice>}
      {refusal && (
        <Notice tone="error" className="mt-4">
          {refusal}
        </Notice>
      )}

      {list.length > 0 ? (
        <ul className="mt-5 divide-y divide-line/60 border-y border-line/60">
          {list.map((p) => (
            <li key={p.id} className="py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-sm">
                  <span className="font-semibold text-bone">{p.name}</span>
                  <span className="text-muted">
                    {" "}
                    · {p.role}
                    {p.id === me ? " · you" : ""} · added {fmtStamp(p.addedAt, f.timezone)}
                  </span>
                </p>
                <form action={changePerson}>
                  <input type="hidden" name="slug" value={f.slug} />
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="what" value="role" />
                  <SubmitButton className="hit py-1 text-xs font-semibold text-flare hover:underline" pendingText="Saving…">
                    Make {p.role === "lead" ? "crew" : "lead"}
                  </SubmitButton>
                </form>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                <details>
                  <summary className="hit inline-block cursor-pointer py-1 text-xs font-semibold text-muted hover:text-bone">New passcode</summary>
                  <form action={changePerson} className="mt-2 flex flex-wrap items-end gap-3">
                    <input type="hidden" name="slug" value={f.slug} />
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="what" value="passcode" />
                    <div>
                      <label className="label" htmlFor={`pc-${p.id}`}>
                        New passcode for {p.name}
                      </label>
                      <input id={`pc-${p.id}`} name="passcode" className="field" minLength={PERSON_PASSCODE_MIN} maxLength={200} required autoComplete="off" spellCheck={false} />
                    </div>
                    <SubmitButton className="btn-small" pendingText="Saving…">
                      Set it
                    </SubmitButton>
                  </form>
                </details>
                <details>
                  <summary className="hit inline-block cursor-pointer py-1 text-xs font-semibold text-muted hover:text-bone">Remove</summary>
                  <form action={changePerson} className="mt-2">
                    <input type="hidden" name="slug" value={f.slug} />
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="what" value="remove" />
                    <SubmitButton className="btn-small" pendingText="Removing…">
                      Remove {p.name}
                    </SubmitButton>
                    <p className="mt-1 text-xs text-muted">Their sign-in stops working. What they entered stays, under their name.</p>
                  </form>
                </details>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-5 text-sm text-muted">Nobody is listed yet, so everyone signs in with the shared passcode and the software cannot tell them apart. Add yourself first, as the lead.</p>
      )}

      {list.length < MAX_PEOPLE && (
        <form action={addPerson} className="mt-5 grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end">
          <OnceToken />
          <input type="hidden" name="slug" value={f.slug} />
          <div>
            <label className="label" htmlFor="person-name">
              Name
            </label>
            <input id="person-name" name="name" className="field" maxLength={60} required autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor="person-role">
              Role
            </label>
            <select id="person-role" name="role" className="field" defaultValue={hasLead(f) ? "crew" : "lead"}>
              <option value="lead">Lead</option>
              <option value="crew">Crew</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="person-passcode">
              Their passcode <span className="font-normal text-muted">({PERSON_PASSCODE_MIN} or more characters)</span>
            </label>
            <input id="person-passcode" name="passcode" className="field" minLength={PERSON_PASSCODE_MIN} maxLength={200} required autoComplete="off" spellCheck={false} />
          </div>
          <SubmitButton className="btn-small" pendingText="Adding…">
            Add the person
          </SubmitButton>
        </form>
      )}

      <div className="mt-6 border-t border-line/60 pt-4">
        <p className="text-sm">
          <span className="font-semibold text-bone">Shared passcode: {shared ? "on" : "off"}.</span>{" "}
          <span className="text-muted">
            {!list.length
              ? "It is the only way in until somebody is listed."
              : !hasLead(f)
                ? "It stays on, and can change the setup, until one person is a lead."
                : shared
                  ? "Anyone with it can still do the daily work, and their entries say only \u201cthe grower\u201d."
                  : "Only the people listed sign in."}
          </span>
        </p>
        {(mayTurnOff || !shared) && (
          <form action={setSharedPasscode} className="mt-2">
            <input type="hidden" name="slug" value={f.slug} />
            <input type="hidden" name="off" value={shared ? "1" : "0"} />
            <SubmitButton className="btn-small" pendingText="Saving…">
              {shared ? "Turn the shared passcode off" : "Turn the shared passcode back on"}
            </SubmitButton>
          </form>
        )}
        {hasLead(f) && shared && !mayTurnOff && <p className="mt-2 text-xs text-muted">To turn it off, sign in with your own passcode first.</p>}
      </div>

      <p className="mt-5 text-sm">
        <Link href={`${base}/activity`} className="hit inline-block py-1 font-semibold text-flare underline underline-offset-2 hover:text-bone">
          See the history of changes
        </Link>
      </p>
    </section>
  );
}
