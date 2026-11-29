"use client";

import { useEffect, useState, type ComponentProps } from "react";
import SubmitButton from "./SubmitButton";

/**
 * A submit that takes two presses, for anything that removes or replaces
 * stored data in one go. No browser dialog. The first press arms it: the
 * label becomes confirmText and a polite note tells a screen reader to press
 * again. A second press within 6 seconds sends the form. Escape, moving away
 * from the button, or the 6 seconds running out puts it back.
 *
 *   <form action={deleteEvent}>
 *     <input type="hidden" name="id" value={e.id} />
 *     <ConfirmButton aria-label={`Remove "${e.title}"`}>Remove</ConfirmButton>
 *   </form>
 *
 *   <ConfirmButton formAction={resetTasks} confirmText="Press again to replace the list">Use the standard list</ConfirmButton>
 *
 * It is a SubmitButton underneath, so it shows "Removing…" while the form is
 * sent and a double press cannot send twice. className defaults to btn-small
 * and the hit area grows to 44px around it (the .hit class). The button
 * grows when armed: keep confirmText short in a tight row. With scripts off
 * one press sends, as a plain submit.
 */

type Props = Omit<ComponentProps<"button">, "type"> & { confirmText?: string; pendingText?: string };

const ARMED_MS = 6000;

export default function ConfirmButton({ children, confirmText = "Press again to remove", pendingText = "Removing…", className = "btn-small", onClick, onKeyDown, onBlur, ...rest }: Props) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), ARMED_MS);
    return () => window.clearTimeout(t);
  }, [armed]);

  // A name given for the idle button ("Remove "Defoliation"") keeps the words
  // on screen in front of it while armed, so voice control can still say them.
  const named = rest["aria-label"];
  return (
    <>
      <SubmitButton
        {...rest}
        aria-label={named && armed ? `${confirmText}, ${named}` : named}
        className={`hit ${className}`}
        pendingText={pendingText}
        data-armed={armed ? "true" : undefined}
        onClick={(e) => {
          onClick?.(e);
          if (e.defaultPrevented) return;
          if (!armed) {
            // The first press only arms it: no submit.
            e.preventDefault();
            setArmed(true);
            return;
          }
          setArmed(false);
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (armed && e.key === "Escape") {
            e.preventDefault();
            setArmed(false);
          }
        }}
        onBlur={(e) => {
          onBlur?.(e);
          setArmed(false);
        }}
      >
        {armed ? confirmText : children}
      </SubmitButton>
      {/* Always in the page, so the words are announced when they appear. */}
      <span role="status" className="sr-only">
        {armed ? "Press it again to confirm." : ""}
      </span>
    </>
  );
}
