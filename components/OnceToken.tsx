"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

/**
 * A hidden field carrying a fresh random token, for a form whose action
 * creates something. The action asks once() (lib/once.ts) before it writes,
 * so a double tap, or a form the browser sends twice, makes one record.
 *
 *   <form action={createRoom}>
 *     <OnceToken />
 *     ...
 *     <SubmitButton>Add the room</SubmitButton>
 *   </form>
 *
 * Sending the form spends the token. When the send ends and the form is
 * still on screen (a refusal drew it again), the field takes a new token, and
 * a form drawn again later (Back, or reopened) starts with a new one too. So
 * a second deliberate send is never mistaken for a repeat; only presses
 * inside one send share a token. It must sit inside its form.
 */

// The same name as ONCE_FIELD in lib/once.ts, which this client file cannot import.
const FIELD = "once";

function fresh(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export default function OnceToken() {
  // The server draws one token and the browser another when it takes over.
  // Either is new and either works, so the difference is not a fault.
  const [token, setToken] = useState(fresh);
  const { pending } = useFormStatus();
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending) setToken(fresh());
    was.current = pending;
  }, [pending]);
  return <input type="hidden" name={FIELD} value={token} suppressHydrationWarning />;
}
