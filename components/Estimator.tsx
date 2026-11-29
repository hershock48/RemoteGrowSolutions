"use client";

import Link from "next/link";
import { useState } from "react";
import { inquiryHref } from "@/lib/inquiry";
import { quote, TIERS, usd } from "@/lib/pricing";
import InquiryForm from "./InquiryForm";

/**
 * The subscription estimator. Two numbers in, a tier out, and the reason:
 * which of the two numbers set it. Works as a plain pair of inputs with
 * JavaScript off (the table beside it carries every tier), and recomputes on
 * every keystroke with it on.
 *
 * It ends in the next step: a link to the inquiry form that carries the two
 * numbers, which the form puts in its boxes (components/InquiryForm). With
 * scripts off the link carries the defaults.
 */
export default function Estimator({ lights = 300, rooms = 4 }: { lights?: number; rooms?: number }) {
  const [l, setL] = useState(String(lights));
  const [r, setR] = useState(String(rooms));
  const q = quote(Number(l), Number(r));
  const idx = TIERS.indexOf(q.tier);

  return (
    <div className="card p-6 sm:p-8">
      <p className="eyebrow">Subscription estimator</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="est-lights">
            Flowering lights, total
          </label>
          <input id="est-lights" className="field" inputMode="numeric" type="number" min={0} max={5000} value={l} onChange={(e) => setL(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="est-rooms">
            Flower rooms
          </label>
          <input id="est-rooms" className="field" inputMode="numeric" type="number" min={0} max={100} value={r} onChange={(e) => setR(e.target.value)} />
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-6" aria-live="polite">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            {q.tier.name} <span>· tier {idx + 1}</span>
          </p>
          <p className="mt-1 font-display text-4xl font-bold text-bone">
            {usd(q.tier.monthly)}
            {q.tier.open ? "+" : ""}
            <span className="text-lg font-semibold text-muted">/month</span>
          </p>
          <p className="mt-1 text-sm text-muted">
            {usd(q.annual)}
            {q.tier.open ? "+" : ""} a year.{" "}
            {q.driver === "both"
              ? "Lights and rooms land in the same tier."
              : q.driver === "lights"
                ? `Set by light count. Rooms alone would be ${q.byRooms.name}.`
                : `Set by room count. Lights alone would be ${q.byLights.name}.`}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 text-sm">
          <dt className="text-muted">By lights</dt>
          <dd className="font-semibold text-bone">{q.byLights.name}</dd>
          <dt className="text-muted">By rooms</dt>
          <dd className="font-semibold text-bone">{q.byRooms.name}</dd>
        </dl>
      </div>
      {q.tier.open && (
        <p className="mt-4 text-sm text-muted">
          Enterprise starts at {usd(q.tier.monthly)}. Operations well past 750 lights or nine rooms are quoted on their own.
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={inquiryHref(l, r)} className="btn-primary">
          Tell us about your facility
        </Link>
        <p className="text-sm text-muted">Your lights and rooms go into the form.</p>
      </div>
    </div>
  );
}

/**
 * The inquiry form the estimator leads to (components/InquiryForm), handed
 * on from this file on purpose. The build bundles each page's client
 * components together, and with the home page importing the form from its
 * own file, the home page and /pricing stopped sharing one bundle. Every
 * public page then prefetched a second copy of the estimator and of
 * next/link through the header: /login went from 145 KB to 151 KB of
 * scripts, over the 150 KB budget (glaze/scripts/perf-check.mjs). /pricing
 * fetches the form's code with the estimator's now, which costs less.
 *
 * It cannot be loaded lazily behind a Suspense boundary: the form waits on
 * its action's hidden fields while the server draws it, and inside a
 * boundary React then sends it out of order, hidden until a script moves it,
 * so with scripts off it never showed.
 */
export { InquiryForm };
