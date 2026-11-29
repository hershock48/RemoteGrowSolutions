"use client";

import { useEffect, useState } from "react";
import { forgetPasscode, heldPasscode } from "@/lib/handover";

/**
 * The two lines a new facility's grower needs, large, with a button that
 * copies them for a text message. The passcode comes from this tab's memory
 * of what was typed (lib/handover.ts), so it shows on the screen that follows
 * Create facility and nowhere else: a reload, another device or a later
 * visit gets a sentence instead, because the server keeps only a hash.
 */
export default function HandOver({ name, slug, signIn }: { name: string; slug: string; signIn: string }) {
  const [passcode, setPasscode] = useState<string | null>(null);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");

  useEffect(() => {
    const held = heldPasscode(slug);
    if (held) setPasscode(held);
    // Shown once: leaving this screen forgets it.
    return () => forgetPasscode();
  }, [slug]);

  const copy = async () => {
    const text = [name, `Sign in at ${signIn}`, `Sign-in name: ${slug}`, passcode ? `Passcode: ${passcode}` : ""].filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  // Long names break after a hyphen first, and mid-word only when nothing else fits.
  const big = "mt-1 font-mono text-2xl font-semibold text-bone [overflow-wrap:anywhere] sm:text-3xl";
  return (
    <div className="card mt-6 max-w-2xl p-6 sm:p-7">
      <dl className="grid gap-5 sm:grid-cols-2">
        <div>
          <dt className="label">Sign-in name</dt>
          <dd className={big}>{slug}</dd>
        </div>
        <div>
          <dt className="label">Passcode</dt>
          {passcode ? (
            <dd className={big}>{passcode}</dd>
          ) : (
            <dd className="mt-1 text-sm text-muted">It is the one you typed. It is stored scrambled, so it cannot be shown again.</dd>
          )}
        </div>
      </dl>
      <p className="mt-5 text-sm text-muted">
        They sign in at <span className="text-bone [overflow-wrap:anywhere]">{signIn}</span>
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="btn-ghost" onClick={copy}>
          {passcode ? "Copy both for a text" : "Copy the sign-in name for a text"}
        </button>
        <span role="status" className="text-sm text-muted">
          {copied === "yes" ? "Copied." : copied === "no" ? "This browser would not copy. Select the lines and copy them." : ""}
        </span>
      </div>
    </div>
  );
}
