"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Notice from "./Notice";
import PasscodeField from "./PasscodeField";
import SubmitButton from "./SubmitButton";
import { resetPasscode } from "@/app/f/actions";
import { makePasscode } from "@/lib/handover";

/**
 * The consultant's passcode reset on a facility's profile: the repair when a
 * grower cannot get in. He reads the new passcode out by phone, so it shows
 * as it is typed, and "Make one" fills in one that is easy to say. Once the
 * change is saved, the card shows it with the sign-in name, so what he reads
 * out is what was saved.
 *
 * The server answers "changed" or "too short" and never sends the passcode
 * back; it keeps only the hash. The card shows the passcode this tab sent,
 * from its own memory, until the page is left. With scripts off the change
 * still saves, and the card confirms it without the passcode.
 */
export default function PasscodeReset({ slug, minLength }: { slug: string; minLength: number }) {
  const [state, act, pending] = useActionState(resetPasscode, null);
  // What this tab sent with the last press. Shown only once the server says it was saved.
  const [sent, setSent] = useState("");
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const form = useRef<HTMLFormElement>(null);
  const box = () => (form.current?.elements.namedItem("passcode") as HTMLInputElement | null) ?? null;

  useEffect(() => setCopied(""), [state]);

  // A browser can refuse the clipboard (permission denied, or a page not on
  // https), and the press then has to say so, as HandOver does.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sent);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  const changed = !pending && !!state && "at" in state;
  const refused = !pending && !!state && "err" in state;

  return (
    <form
      ref={form}
      id="passcode"
      action={act}
      onSubmit={(e) => setSent(String(new FormData(e.currentTarget).get("passcode") ?? "").trim())}
      className="card mt-8 scroll-mt-28 p-6"
    >
      <input type="hidden" name="slug" value={slug} />
      {changed && (
        <Notice className="mb-5">
          <p>Passcode changed. Every device that was signed in to this facility is now signed out.</p>
          {sent ? (
            <>
              {/* Each value under its name, so a passcode has the card's width and
                  does not break at a hyphen on a phone while it is read out. */}
              <dl className="mt-3 space-y-2">
                <div>
                  <dt className="text-xs text-muted">Sign-in name</dt>
                  <dd className="font-mono text-base [overflow-wrap:anywhere]">{slug}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Passcode</dt>
                  <dd className="font-mono text-lg font-semibold [overflow-wrap:anywhere]">{sent}</dd>
                </div>
              </dl>
              <p className="mt-3">Read both to the grower. The passcode is not shown again once you leave this page.</p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <button type="button" className="btn-small hit" onClick={copy}>
                  {copied === "yes" ? "Copied" : "Copy the passcode"}
                </button>
                {/* Inside the notice's own status region, so it is read out when it appears. */}
                {copied === "no" && <span>This browser would not copy. Select the passcode and copy it.</span>}
              </div>
            </>
          ) : (
            <p className="mt-1">Tell the grower the new passcode by phone.</p>
          )}
        </Notice>
      )}
      {refused && (
        <div id="new-passcode-error" className="mb-5">
          <Notice tone="error">The passcode needs at least {minLength} characters, and it cannot be one a person listed here already signs in with. Nothing was changed.</Notice>
        </div>
      )}
      <label className="label" htmlFor="new-passcode">
        New facility passcode
      </label>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-[220px] flex-1">
          <PasscodeField
            id="new-passcode"
            name="passcode"
            autoComplete="off"
            defaultShown
            required
            minLength={minLength}
            // The server trims the passcode, so spaces at either end do not count towards its length.
            pattern={`\\s*\\S.{${Math.max(0, minLength - 2)},}\\S\\s*`}
            title={`At least ${minLength} characters, not counting spaces at either end.`}
            maxLength={200}
            aria-describedby={refused ? "new-passcode-error new-passcode-hint" : "new-passcode-hint"}
            aria-invalid={refused || undefined}
          />
        </div>
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            const el = box();
            if (!el) return;
            el.value = makePasscode();
            el.focus();
          }}
        >
          Make one
        </button>
        <SubmitButton className="btn-ghost" pendingText="Changing…">
          Change passcode
        </SubmitButton>
      </div>
      <span id="new-passcode-hint" className="hint">
        Tell the grower by phone. Changing it signs out every device.
      </span>
    </form>
  );
}
