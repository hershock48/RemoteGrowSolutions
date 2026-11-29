"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";

/**
 * The submit button for a form that posts to a server action.
 *
 *   <form action={saveRoom}>
 *     ...
 *     <SubmitButton>Save the room</SubmitButton>
 *   </form>
 *
 *   <SubmitButton className="btn-ghost" name="approve" value="yes" pendingText="Approving…">Approve</SubmitButton>
 *   <SubmitButton formAction={deliverCall}>Save and deliver</SubmitButton>
 *
 * While the form is being sent, every SubmitButton in it is unavailable
 * (aria-disabled, so a keyboard user keeps their place) and the one that was
 * pressed reads pendingText at the width it already had, so nothing jumps.
 *
 * A second press that lands before React has drawn that is stopped too. The
 * first submit marks the form (data-sending) and a submit while the mark is
 * fresh, or while the form is being sent, goes nowhere. The mark clears when
 * the send ends, or after 1.5 seconds if nothing took the submit (a form
 * whose own onSubmit stopped it).
 *
 * Takes what a <button> takes (className, formAction, name, value, disabled,
 * onClick, aria-*), except type. className defaults to btn-primary. It must
 * sit inside its form. With scripts off it is a plain submit button, and the
 * action's once() check (lib/once.ts) is what stops a repeat.
 */

type Props = Omit<ComponentProps<"button">, "type"> & { pendingText?: string };

export default function SubmitButton({ children, pendingText = "Saving…", className = "btn-primary", disabled, onClick, ...rest }: Props) {
  const { pending } = useFormStatus();
  const ref = useRef<HTMLButtonElement>(null);
  // Whether this is the button that sent the form, so a second button in the
  // same form ("Save" beside "Save and deliver") does not read "Saving…" too.
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    const form = el?.form;
    if (!el || !form) return;
    // A submit with no submitter (Enter in a form with no submit button,
    // form.requestSubmit()) counts as every button's.
    return watch(form, (submitter) => setPressed(submitter === el || submitter === null));
  }, []);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    if (pending) form.dataset.sending = "pending";
    else {
      delete form.dataset.sending;
      setPressed(false);
    }
  }, [pending]);

  const busy = pending && pressed;
  return (
    <button
      {...rest}
      ref={ref}
      type="submit"
      className={`${className}${busy ? " cursor-progress" : pending ? " opacity-60" : ""}`}
      disabled={disabled}
      aria-disabled={pending || undefined}
      aria-busy={busy || undefined}
      onClick={(e) => {
        // While the form is on its way, a press does nothing, the caller's handler included.
        if (pending) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {/* Both labels share one cell, so the button is as wide as the wider of
          them in either state. The hidden one is out of the accessibility tree. */}
      <span className="grid justify-items-center">
        <span className={`col-start-1 row-start-1 ${busy ? "invisible" : ""}`}>{children}</span>
        <span className={`col-start-1 row-start-1 ${busy ? "" : "invisible"}`}>{pendingText}</span>
      </span>
    </button>
  );
}

type Listener = (submitter: Element | null) => void;

const watched = new WeakMap<HTMLFormElement, Set<Listener>>();
const FRESH_MS = 1500;

/**
 * One guard per form, however many SubmitButtons it holds. It runs on the
 * form itself, before React's handler on the page root, so a repeat it stops
 * never reaches the action.
 */
function watch(form: HTMLFormElement, fn: Listener): () => void {
  let listeners = watched.get(form);
  if (!listeners) {
    const set = new Set<Listener>();
    listeners = set;
    watched.set(form, set);
    form.addEventListener("submit", (e) => {
      const mark = form.dataset.sending;
      if (mark === "pending" || (mark && Date.now() - Number(mark) < FRESH_MS)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      form.dataset.sending = String(Date.now());
      const submitter = (e as SubmitEvent).submitter ?? null;
      for (const l of set) l(submitter);
    });
  }
  listeners.add(fn);
  const own = listeners;
  return () => {
    own.delete(fn);
  };
}
