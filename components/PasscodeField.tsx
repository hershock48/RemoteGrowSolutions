"use client";

import { useId, useState, type ComponentProps } from "react";

/**
 * A passcode box with a Show button, in the .field look.
 *
 *   <label className="label" htmlFor="passcode">Passcode</label>
 *   <PasscodeField id="passcode" name="passcode" autoComplete="current-password" required />
 *
 *   <PasscodeField id="pc" name="passcode" autoComplete="new-password" defaultShown minLength={PASSCODE_MIN} />
 *
 * Show is a toggle (aria-pressed, aria-controls): pressed, the passcode is
 * shown as text in a fixed-width face, so 1 and l or 0 and O can be told
 * apart when it is read out to a grower. autoComplete is required, so every
 * use says whether it is a sign-in (current-password) or a new passcode
 * (new-password, or off). Spell check, capitals and autocorrect are off.
 * KeepTyped never keeps it (data-keep="off"), shown or not. Any other prop
 * goes to the <input>.
 */

type Props = Omit<ComponentProps<"input">, "type" | "autoComplete"> & {
  autoComplete: "current-password" | "new-password" | "off";
  /** Start with the passcode shown, where the person must read it back (a consultant setting one). */
  defaultShown?: boolean;
};

export default function PasscodeField({ id, autoComplete, defaultShown = false, className = "", ...rest }: Props) {
  const own = useId();
  const box = id ?? own;
  const [shown, setShown] = useState(defaultShown);
  return (
    <span className="relative block">
      <input
        {...rest}
        id={box}
        type={shown ? "text" : "password"}
        autoComplete={autoComplete}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        data-keep="off"
        className={`field pr-[5.5rem] ${shown ? "font-mono" : ""} ${className}`}
      />
      <button
        type="button"
        aria-controls={box}
        aria-pressed={shown}
        onClick={() => setShown((s) => !s)}
        className="hit absolute right-1.5 top-1/2 inline-flex min-h-[32px] -translate-y-1/2 items-center rounded-md border border-transparent px-3 text-xs font-semibold text-muted hover:text-bone aria-pressed:border-edge aria-pressed:bg-ink-raised aria-pressed:text-bone"
      >
        Show<span className="sr-only"> passcode</span>
      </button>
    </span>
  );
}
