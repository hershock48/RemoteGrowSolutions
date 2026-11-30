"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import PasscodeField from "./PasscodeField";
import { holdPasscode, heldPasscode, makePasscode } from "@/lib/handover";
import { slugify } from "@/lib/forms";

/**
 * The passcode box of the new-facility form. The consultant reads the
 * passcode out to the grower, so it shows as it is typed (PasscodeField,
 * shown), and "Make one" fills in one that is easy to say.
 *
 * When the form is sent, the passcode is held in this tab's memory
 * (lib/handover.ts) under the sign-in name the server will make, so the
 * screen that follows can show it once. A refused form gets it back from
 * there: KeepTyped never keeps a passcode. Nothing here writes to storage.
 * It must sit inside the form, beside boxes named "name" and "slug".
 */
export default function NewPasscode({ invalid, describedBy, minLength }: { invalid?: boolean; describedBy?: string; minLength: number }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const { pending } = useFormStatus();

  const form = () => anchor.current?.closest("form") ?? null;
  const box = () => (form()?.elements.namedItem("passcode") as HTMLInputElement | null) ?? null;

  /** Write a value the way typing would, so KeepTyped and React see it. */
  const put = (value: string) => {
    const el = box();
    if (!el) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };

  // Hold what is sent, under the sign-in name the server will make from it.
  useEffect(() => {
    const f = form();
    if (!f) return;
    const onSend = () => {
      const value = (name: string) => String((f.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "").trim();
      // As createFacility makes it, with no hyphen left at the end of the cut.
      holdPasscode(slugify(value("slug").slice(0, 40) || value("name").slice(0, 120)).replace(/-+$/, ""), box()?.value.trim() ?? "");
    };
    f.addEventListener("submit", onSend);
    return () => f.removeEventListener("submit", onSend);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once; form and box find the elements through a ref each time they are called
  }, []);

  // A refused form gets the passcode back: when the page is drawn, and when a
  // send ends with the form still on screen (React empties it after an action).
  useEffect(() => {
    if (pending || !new URLSearchParams(window.location.search).get("err")) return;
    const held = heldPasscode();
    if (held && !box()?.value) put(held);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when a send ends; box and put find the element through a ref each time they are called
  }, [pending]);

  return (
    <>
      <span ref={anchor} hidden />
      <PasscodeField
        id="passcode"
        name="passcode"
        autoComplete="new-password"
        defaultShown
        required
        minLength={minLength}
        maxLength={200}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      <button
        type="button"
        className="btn-small hit mt-2"
        onClick={() => {
          put(makePasscode());
          box()?.focus();
        }}
      >
        Make one
      </button>
    </>
  );
}
