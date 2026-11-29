"use client";

import { useEffect, useRef } from "react";

/**
 * The room form's checks that need two boxes at once, run in the browser so
 * the refusals a person can see coming never reach the server: half a target
 * pair, a schedule typed without its light times, a P1 or P2 begun and not
 * finished. Each one sets the browser's own message on the empty box, so Save
 * stops there and says why. The server makes the same checks (lib/roomform),
 * and without scripts it is the one that answers.
 *
 * The form marks the boxes: data-pair (a pair's key; data-required when the
 * pair can never be empty), data-sched (p1, p2 or lights) with data-need on a
 * phase's three needed boxes, and data-msg with the sentence to show. Lights
 * off carries data-same, the sentence for a lights off typed the same as
 * lights on. Values KeepTyped puts back come as input events, so they are
 * checked too.
 */
export default function RoomFormChecks() {
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    const all = (sel: string) => Array.from(form.querySelectorAll<HTMLInputElement>(sel));
    const set = (el: HTMLInputElement, bad: boolean) => el.setCustomValidity(bad && el.value === "" ? (el.dataset.msg ?? "") : "");
    const check = () => {
      const pairs = new Map<string, HTMLInputElement[]>();
      for (const el of all("input[data-pair]")) pairs.set(el.dataset.pair!, [...(pairs.get(el.dataset.pair!) ?? []), el]);
      for (const els of pairs.values()) {
        const need = els.some((e) => e.value !== "") || els[0].dataset.required !== undefined;
        for (const e of els) set(e, need);
      }
      const sched = all("input[data-sched]");
      const typed = sched.some((e) => e.value !== "");
      for (const e of sched) {
        const p = e.dataset.sched;
        if (p === "lights") set(e, typed);
        else if (e.dataset.need !== undefined) set(e, sched.some((x) => x.dataset.sched === p && x.value !== ""));
      }
      // The server refuses a day whose lights go off when they come on.
      const [on, off] = sched.filter((e) => e.dataset.sched === "lights");
      if (on && off?.dataset.same !== undefined && off.value !== "" && off.value === on.value) off.setCustomValidity(off.dataset.same);
    };
    check();
    form.addEventListener("input", check);
    form.addEventListener("change", check);
    return () => {
      form.removeEventListener("input", check);
      form.removeEventListener("change", check);
    };
  }, []);
  return <span ref={anchor} hidden />;
}
