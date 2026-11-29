"use client";

import { Suspense, useActionState, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useSearchParams } from "next/navigation";
import { submitInquiry } from "@/app/actions";
import Notice from "./Notice";
import OnceToken from "./OnceToken";
import SubmitButton from "./SubmitButton";
import { wholeCount, type InquiryProblem, type InquiryState } from "@/lib/inquiry";

/**
 * The inquiry form on the home page. Its action answers the form instead of
 * redirecting (lib/inquiry.ts has why), so:
 *
 *   refused   everything typed stays in the boxes, the reason sits under the
 *             box it is about, and that box takes focus.
 *   sent      the form gives way to one line saying who has it, and focus
 *             moves to that line.
 *
 * With scripts off the browser posts to /#inquiry and the page comes back
 * drawn with the same answer, scrolled to the form. Browsers skip autofocus on
 * a page opened at a #section, so there the answer is placed where that
 * landing shows it: at the top of the form or beside the first boxes.
 *
 * Arriving from the estimator (/?lights=300&rooms=4#inquiry), the two boxes
 * are filled in with its numbers and a line says so.
 */

const KEEP = "public:inquiry:new";

/** The line that says the estimator filled a box in. The boxes it filled point to it. */
const HINT = "iq-est-hint";

type Filled = { lights: boolean; rooms: boolean };

/**
 * KeepTyped draws nothing on the server, so its code can follow the page's
 * instead of riding in the bundle every public page prefetches. It is the
 * largest part of this form's code. It is fetched once the form is drawn, and
 * not with lazy(): a lazy() whose fetch fails throws while drawing, and the
 * error screen covers the whole home page until a full reload. Fetched here,
 * a failure leaves the form working without it.
 */
function useKeepTyped() {
  const [Keep, setKeep] = useState<typeof import("./KeepTyped").default | null>(null);
  useEffect(() => {
    let on = true;
    import("./KeepTyped")
      .then((m) => {
        if (on) setKeep(() => m.default);
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);
  return Keep;
}

/** A box the answer blames is edged in the alert colour, beside the words under it. */
const BOX = "field aria-[invalid=true]:border-alert";

const SAY: Record<InquiryProblem, string> = {
  name: "Add your name so we know who we are answering.",
  email: "That email address looks incomplete. Check the part after the @.",
  contact: "Add an email address or a phone number so we can answer.",
  slow: "That is a lot of messages from one place. Try again in an hour.",
};

export default function InquiryForm({ owner, platforms }: { owner: string; platforms: readonly string[] }) {
  const [state, send] = useActionState(submitInquiry, {} as InquiryState, "/#inquiry");
  const thanks = useRef<HTMLDivElement>(null);
  // The page is prerendered, so a token drawn on the server would be one token
  // for every visitor. It is drawn in the browser instead. Until then, and with
  // scripts off, the send carries none, and the action knows a repeat by the
  // caller and the words (lib/inquiry.ts repeatToken).
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  // The estimator's numbers are put in once per arrival, not again when a
  // refused form is drawn over what the visitor has since changed.
  const filled = useRef("");
  const [est, setEst] = useState<Filled>({ lights: false, rooms: false });
  const Keep = useKeepTyped();

  useEffect(() => {
    if (state.sent) thanks.current?.focus({ preventScroll: true });
  }, [state.sent]);

  if (state.sent) {
    return (
      <div ref={thanks} tabIndex={-1} className="mt-6">
        {Keep && <Keep id={KEEP} done />}
        <Notice tone="ok">{owner} has your inquiry and will be in touch.</Notice>
      </div>
    );
  }

  const v = state.values ?? {};
  const p = new Set(state.problems ?? []);
  const badEmail = p.has("email") || p.has("contact");
  const first = p.has("name") ? "name" : badEmail ? "email" : null;
  const said = (box: "name" | "email" | "contact") => (p.has(box) ? `iq-${box}-err` : undefined);

  return (
    // A new answer draws the form again, so every box (the select too) starts
    // from what was sent. A form reset after the send would put the select
    // back to "Choose one".
    <form key={state.at ?? 0} action={send} className="mt-6 grid gap-4 sm:grid-cols-2">
      {Keep && <Keep id={KEEP} />}
      {live && <OnceToken />}
      {/* At the top, so a visitor with scripts off, who lands on #inquiry, sees it. */}
      {p.has("slow") && (
        <div className="sm:col-span-2">
          <Notice tone="error">{SAY.slow}</Notice>
        </div>
      )}
      <div>
        <label className="label" htmlFor="iq-name">
          Your name
        </label>
        <input
          id="iq-name"
          name="name"
          className={BOX}
          autoComplete="name"
          required
          maxLength={120}
          defaultValue={v.name}
          aria-invalid={p.has("name") || undefined}
          aria-describedby={said("name")}
          autoFocus={first === "name"}
        />
        {p.has("name") && (
          <span id="iq-name-err" className="error">
            {SAY.name}
          </span>
        )}
      </div>
      <div>
        <label className="label" htmlFor="iq-facility">
          Facility or company
        </label>
        <input id="iq-facility" name="facility" className="field" autoComplete="organization" maxLength={160} defaultValue={v.facility} />
      </div>
      <div>
        <label className="label" htmlFor="iq-email">
          Email
        </label>
        <input
          id="iq-email"
          name="email"
          type="email"
          className={BOX}
          autoComplete="email"
          maxLength={200}
          defaultValue={v.email}
          aria-invalid={badEmail || undefined}
          aria-describedby={said("email") ?? said("contact")}
          autoFocus={first === "email"}
        />
        {p.has("email") && (
          <span id="iq-email-err" className="error">
            {SAY.email}
          </span>
        )}
        {/* About both boxes. Here it sits between them on a phone, and the phone box points to it too. */}
        {p.has("contact") && (
          <span id="iq-contact-err" className="error">
            {SAY.contact}
          </span>
        )}
      </div>
      <div>
        <label className="label" htmlFor="iq-phone">
          Phone
        </label>
        <input
          id="iq-phone"
          name="phone"
          type="tel"
          className={BOX}
          autoComplete="tel"
          maxLength={40}
          defaultValue={v.phone}
          aria-invalid={p.has("contact") || undefined}
          aria-describedby={said("contact")}
        />
      </div>
      <div>
        <label className="label" htmlFor="iq-lights">
          Flowering lights, total
        </label>
        <input id="iq-lights" name="lights" className="field" inputMode="numeric" maxLength={40} placeholder="e.g. 240" defaultValue={v.lights} aria-describedby={est.lights ? HINT : undefined} />
      </div>
      <div>
        <label className="label" htmlFor="iq-rooms">
          Flower rooms
        </label>
        <input id="iq-rooms" name="rooms" className="field" inputMode="numeric" maxLength={40} placeholder="e.g. 4" defaultValue={v.rooms} aria-describedby={est.rooms ? HINT : undefined} />
      </div>
      <Suspense fallback={null}>
        <FromEstimator filled={filled} onFill={setEst} />
      </Suspense>
      <div>
        <label className="label" htmlFor="iq-sensors">
          Substrate sensors
        </label>
        <select id="iq-sensors" name="sensors" className="field" defaultValue={v.sensors ?? ""}>
          <option value="">Choose one</option>
          {platforms.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="iq-state">
          State
        </label>
        <input id="iq-state" name="state" className="field" maxLength={60} placeholder="Michigan" defaultValue={v.state} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="iq-note">
          Where the rooms are now, and what you want them to become
        </label>
        <textarea id="iq-note" name="note" className="field" maxLength={3000} defaultValue={v.note} />
      </div>
      <div className="sm:col-span-2">
        <SubmitButton pendingText="Sending…">Send</SubmitButton>
      </div>
    </form>
  );
}

/**
 * The estimator's link carries its two numbers in the address. Put them in
 * the boxes when they arrive, including from the estimator on this same page,
 * where the address changes without a new page. `onFill` tells the form which
 * boxes were filled, so each points to the line that says so and a screen
 * reader hears it in the box.
 */
function FromEstimator({ filled, onFill }: { filled: RefObject<string>; onFill: Dispatch<SetStateAction<Filled>> }) {
  const sp = useSearchParams();
  const lights = wholeCount(sp?.get("lights"));
  const rooms = wholeCount(sp?.get("rooms"));
  useEffect(() => {
    onFill((was) => (was.lights === !!lights && was.rooms === !!rooms ? was : { lights: !!lights, rooms: !!rooms }));
    const sig = `${lights}/${rooms}`;
    if (sig === "/" || filled.current === sig) return;
    filled.current = sig;
    for (const [id, value] of [["iq-lights", lights], ["iq-rooms", rooms]]) {
      const box = document.getElementById(id);
      if (value && box instanceof HTMLInputElement) box.value = value;
    }
  }, [lights, rooms, filled, onFill]);
  if (!lights && !rooms) return null;
  // The link drops a box the visitor emptied, so the line names only what came.
  const one = lights && rooms ? "" : lights ? "light count" : "room count";
  return (
    <p id={HINT} className="hint sm:col-span-2">
      {one ? `The estimator filled in your ${one}. Change it if it is off.` : "The estimator filled in your lights and rooms. Change them if they are off."}
    </p>
  );
}
