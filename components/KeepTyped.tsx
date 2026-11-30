"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useSearchParams } from "next/navigation";
import Notice from "./Notice";
import { confirmedBy, plan, readCopy, refusedBy, sameAs, savedAtLabel, storageKey, typedBoxes, type Copy, type Fields } from "@/lib/keeptyped";

/**
 * Keeps what a person types in a form, in their own browser, until the page
 * says the save went through. Place it inside the form, where its one line
 * should appear (usually first).
 *
 *   <form action={saveRoom}>
 *     <KeepTyped id={`${slug}:room:${room?.id ?? "new"}`} done={sp.saved === "1"} />
 *     ...
 *   </form>
 *
 * Every named box is saved as it is typed in (debounced), except hidden,
 * password and file boxes and anything marked data-keep="off" (PasscodeField
 * is). Then, when the form is drawn:
 *
 *   ?err= in the address   the server refused this form's send: what was
 *                          typed goes back into the boxes at once, and one
 *                          line says so. A form on the same page that was not
 *                          the one sent is left alone.
 *   a copy that was sent   and never confirmed (the page failed, the sign-in
 *                          ran out, the wifi dropped): one line offers it,
 *                          "You have unsaved text from 9:14 AM", with Put it
 *                          back and Discard. Nothing is overwritten without
 *                          that press.
 *   done                   the page shows the save went through: the copy is
 *                          dropped.
 *
 * The copy is also dropped when the send ends with the form still on screen
 * and no ?err=, and when the form is left for a page whose address carries
 * saved=. A save that lands anywhere else should render
 * <KeepTyped id="the same id" done /> on that page; outside a form it only
 * drops the copy.
 *
 * id names the form and its record, facility first, so two rooms or two days
 * never share a copy. storage is "session" (default, ends with the tab) or
 * "local" (outlives it; the day's entry). A picked file cannot be kept, and
 * the line says so when one was picked. Every storage call is guarded: with
 * storage blocked (private mode, a full quota) the form works as before.
 *
 * typedOnly keeps only the boxes that read differently from what the page
 * drew (an uncontrolled form: defaultValue, defaultChecked, defaultSelected).
 * It is for a form drawn from a record somebody else can save while it is
 * open (the room profile): a copy put back into the form drawn from their
 * save then changes only what this person typed.
 *
 * Two choices for a form that catches its own failed sends and stays on
 * screen (the day's entry): savedElsewhere, when a save always lands on an
 * address with saved=, so a send that ends here without one saved nothing and
 * the copy stays; and offerUnsent, which offers a copy that was typed and
 * never sent too, since a tap away from that form loses real work.
 */

type Props = {
  id: string;
  storage?: "session" | "local";
  done?: boolean;
  /** Keep only the boxes typed in, not every box. Every box must be uncontrolled. */
  typedOnly?: boolean;
  /** A save always lands on an address with saved=. A send that ends with the form still here and no saved= keeps the copy, as sent. */
  savedElsewhere?: boolean;
  /** Offer a copy that was typed and never sent, as well as one that was sent. */
  offerUnsent?: boolean;
  /** For the line's wrapper. Defaults to col-span-full, so it spans a grid form. */
  className?: string;
};

export default function KeepTyped(props: Props) {
  // Reading the address needs a Suspense boundary on a page that is prerendered.
  return (
    <Suspense fallback={null}>
      <Keeper {...props} />
    </Suspense>
  );
}

type Say = { kind: "back"; files: string } | { kind: "offer"; at: number; files: string } | null;

function Keeper({ id, storage = "session", done = false, typedOnly = false, savedElsewhere = false, offerUnsent = false, className = "col-span-full" }: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const refused = !!useSearchParams()?.get("err");
  const { pending } = useFormStatus();
  const [say, setSay] = useState<Say>(null);
  // This form was sent from this page and its outcome has not been seen yet.
  const sent = useRef(false);
  // Values KeepTyped writes into the form are not typing.
  const quiet = useRef(false);

  const formOf = () => anchor.current?.closest("form") ?? null;

  const putBack = (form: HTMLFormElement, copy: Copy) => {
    quiet.current = true;
    try {
      fill(form, copy.fields);
    } finally {
      quiet.current = false;
    }
    keep(storage, id, { ...copy, sent: undefined });
    setSay({ kind: "back", files: noun(form, copy.files) });
  };

  // When the form is drawn, and when the page turns to refused or done.
  useEffect(() => {
    const form = formOf();
    const copy = load(storage, id);
    const p = plan({ copy, form: form ? readForm(form) : {}, refused, done, here: address(), offerUnsent });
    if (p === "clear") {
      drop(storage, id);
      setSay(null);
    }
    if (!form || !copy) return;
    if (p === "restore") putBack(form, copy);
    else if (p === "offer") setSay({ kind: "offer", at: copy.at, files: noun(form, copy.files) });
    // putBack and formOf only read refs and the props listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
  }, [id, storage, refused, done, offerUnsent]);

  // Typing keeps a copy; sending marks it sent.
  useEffect(() => {
    const form = formOf();
    if (!form) return;
    let timer: number | undefined;
    // Where the last send left from: a page that still reads the same after
    // the form went away (an error screen) has not confirmed anything.
    let sentFrom = "";
    const write = (sentAt?: number) => keep(storage, id, { at: Date.now(), sent: sentAt, from: sentAt ? sentFrom : undefined, files: picked(form), fields: typedOnly ? typedBoxes(readForm(form, true), readForm(form)) : readForm(form) });
    const onType = () => {
      if (quiet.current) return;
      // Typing over an offer is a choice of the new text.
      setSay((s) => (s?.kind === "offer" ? null : s));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        write();
      }, 400);
    };
    const onSend = () => {
      window.clearTimeout(timer);
      timer = undefined;
      sentFrom = address();
      write(Date.now());
      sent.current = true;
      setSay(null);
    };
    const flush = () => {
      if (timer === undefined) return;
      window.clearTimeout(timer);
      timer = undefined;
      write();
    };
    const onHide = () => document.visibilityState === "hidden" && flush();
    form.addEventListener("input", onType);
    form.addEventListener("change", onType);
    form.addEventListener("submit", onSend);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      flush();
      form.removeEventListener("input", onType);
      form.removeEventListener("change", onType);
      form.removeEventListener("submit", onSend);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      // The form left the screen after a send. If it went to another address
      // and that one says the save went through, the copy has done its work.
      if (sent.current && address() !== sentFrom && confirmedBy(window.location.search)) drop(storage, id);
    };
  }, [id, storage, typedOnly]);

  // A send ended with this form still on screen.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && sent.current) {
      sent.current = false;
      const form = formOf();
      if (form) {
        if (refusedBy(window.location.search)) {
          // React empties the boxes once an action ends. Put the copy back over that.
          const copy = load(storage, id);
          if (copy && !sameAs(copy.fields, readForm(form))) putBack(form, copy);
        } else if (savedElsewhere && !confirmedBy(window.location.search)) {
          // The form caught a send that saved nothing (the wifi dropped): the copy stays, as sent.
        } else {
          drop(storage, id);
          setSay(null);
        }
      }
    }
    was.current = pending;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- putBack and formOf only read refs and the props listed
  }, [pending, id, storage, savedElsewhere]);

  const offered = () => {
    const form = formOf();
    const copy = load(storage, id);
    if (form && copy) putBack(form, copy);
    else setSay(null);
  };
  const discard = () => {
    drop(storage, id);
    setSay(null);
  };

  return (
    <>
      <span ref={anchor} hidden />
      {say && (
        <div className={className}>
          {say.kind === "back" ? (
            <Notice tone="info">
              What you typed is back in the form.{say.files && ` Pick the ${say.files} again: a picked ${say.files} cannot be kept.`}
            </Notice>
          ) : (
            <Notice tone="info">
              <p>
                You have unsaved text from {savedAtLabel(say.at, Date.now())}.{say.files && ` A picked ${say.files} cannot be kept.`}
              </p>
              <p className="mt-2 flex flex-wrap gap-3">
                <button type="button" className="btn-small hit" onClick={offered}>
                  Put it back
                </button>
                <button type="button" className="btn-small hit" onClick={discard}>
                  Discard
                </button>
              </p>
            </Notice>
          )}
        </div>
      )}
    </>
  );
}

/* ------------------------------ the form ------------------------------ */

/** The page's address as plan() compares it: path and query, no #section. */
const address = () => window.location.pathname + window.location.search;

type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const NOT_KEPT = new Set(["hidden", "password", "file", "submit", "reset", "button", "image"]);

function boxes(form: HTMLFormElement): Box[] {
  const out: Box[] = [];
  for (const el of Array.from(form.elements)) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
    if (!el.name || el.dataset.keep === "off" || el.matches(":disabled")) continue;
    if (el instanceof HTMLInputElement && NOT_KEPT.has(el.type)) continue;
    out.push(el);
  }
  return out;
}

const isTick = (el: Box): el is HTMLInputElement => el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");

/** What the form holds, box by box. `drawn` reads what the page drew instead. */
function readForm(form: HTMLFormElement, drawn = false): Fields {
  const out: Fields = {};
  for (const el of boxes(form)) {
    const list = (out[el.name] ??= []);
    if (drawn) list.push(...drawnValues(el));
    else if (isTick(el)) {
      if (el.checked) list.push(el.value);
    } else if (el instanceof HTMLSelectElement && el.multiple) list.push(...Array.from(el.selectedOptions, (o) => o.value));
    else list.push(el.value);
  }
  return out;
}

/** A box's values as the page drew them: what a form reset goes back to. */
function drawnValues(el: Box): string[] {
  if (isTick(el)) return el.defaultChecked ? [el.value] : [];
  if (el instanceof HTMLSelectElement) {
    const marked = Array.from(el.options).filter((o) => o.defaultSelected);
    if (el.multiple) return marked.map((o) => o.value);
    // With none marked, a list shows its first choice that can be chosen.
    const shown = marked[marked.length - 1] ?? Array.from(el.options).find((o) => !o.disabled);
    return [shown?.value ?? ""];
  }
  return [el.defaultValue];
}

/** Write values into the boxes the way typing would, so React's own handlers (a live sum, a controlled box) see them. */
function fill(form: HTMLFormElement, fields: Fields) {
  const nth: Record<string, number> = {};
  for (const el of boxes(form)) {
    const values = fields[el.name];
    if (!values) continue;
    if (isTick(el)) {
      const want = values.includes(el.value);
      if (el.type === "checkbox" ? el.checked !== want : want && !el.checked) el.click();
      continue;
    }
    if (el instanceof HTMLSelectElement && el.multiple) {
      let changed = false;
      for (const o of Array.from(el.options)) {
        const want = values.includes(o.value);
        if (o.selected !== want) {
          o.selected = want;
          changed = true;
        }
      }
      if (changed) el.dispatchEvent(new Event("change", { bubbles: true }));
      continue;
    }
    const i = nth[el.name] ?? 0;
    nth[el.name] = i + 1;
    const v = values[i];
    if (v === undefined || el.value === v) continue;
    // A choice the list no longer offers is left as the page drew it.
    if (el instanceof HTMLSelectElement && !Array.from(el.options).some((o) => o.value === v)) continue;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const set = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (set) set.call(el, v);
    else el.value = v;
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  }
}

/** Names of file boxes that hold a picked file. */
const picked = (form: HTMLFormElement) =>
  Array.from(form.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter((i) => i.name && i.files?.length)
    .map((i) => i.name);

/** "photo" when every picked box takes pictures, "file" otherwise, "" when none was picked. */
function noun(form: HTMLFormElement, files?: string[]): string {
  if (!files?.length) return "";
  const images = files.every((n) => {
    const el = form.elements.namedItem(n);
    return el instanceof HTMLInputElement && el.accept.includes("image");
  });
  return images ? "photo" : "file";
}

/* ------------------------------ the browser's storage ------------------------------ */

function shelf(kind: "session" | "local"): Storage | null {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function load(kind: "session" | "local", id: string): Copy | null {
  try {
    const box = shelf(kind);
    const raw = box?.getItem(storageKey(id));
    const copy = readCopy(raw, Date.now());
    // Too old, or not ours: take it away rather than read it again.
    if (raw && !copy) box?.removeItem(storageKey(id));
    return copy;
  } catch {
    return null;
  }
}

function keep(kind: "session" | "local", id: string, copy: Copy) {
  try {
    shelf(kind)?.setItem(storageKey(id), JSON.stringify(copy));
  } catch {
    /* storage full or blocked: the form works as it would without this */
  }
}

function drop(kind: "session" | "local", id: string) {
  try {
    shelf(kind)?.removeItem(storageKey(id));
  } catch {
    /* as above */
  }
}
