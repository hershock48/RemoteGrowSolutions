import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Estimator, { InquiryForm } from "@/components/Estimator";
import SampleRoom from "@/components/SampleRoom";
import TierCards from "@/components/TierCards";
import { ADVISORY, INCLUDED, REQUIREMENTS, SENSOR_PLATFORMS, SERVICE_LEVELS, SITE, WEEK } from "@/lib/site";

export const metadata: Metadata = {
  title: `${SITE.name} · ${SITE.tagline}`,
  description:
    "Subscription cultivation management for commercial grows. Daily data from every flower room, scheduled calls, a weekly report, and a dashboard that shows the rooms outside their own targets.",
  // A page's openGraph replaces the layout's whole block, so it names the
  // type and site too. The description comes from the page's own.
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: SITE.name, title: SITE.name, url: "/" },
};

// Reads no query string: the inquiry form takes its answer from its action
// (components/InquiryForm), so this page is built once and served as a file.
export default function Home() {
  return (
    <>
      <Nav />
      <main id="main">
        {/* ── Hero ── The headline leads; the sample room shows the product
            beside it on a wide screen and under the buttons on a phone. */}
        <section className="wrap pt-14 sm:pt-20">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-center xl:grid-cols-[minmax(0,1fr)_420px]">
            <div className="max-w-3xl">
              <p className="eyebrow">Weekly cultivation management, run remotely</p>
              <h1 className="mt-5 text-[2.4rem] leading-[1.05] sm:text-6xl lg:text-5xl xl:text-6xl">
                Your flower rooms, reviewed every week by <span className="text-flare">someone who runs rooms</span>
              </h1>
              <p className="mt-6 text-lg leading-relaxed text-bone/85">
                {SITE.name} is a subscription. Your team enters each room&apos;s readings every day. The
                software compares every reading to the room&apos;s own targets and flags what is outside. Your consultant
                reviews the flagged rooms, spends an hour with you on the phone, and you get a written report of the week
                behind and the week ahead.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="/pricing" className="btn-primary">
                  See pricing
                </Link>
                <Link href="#inquiry" className="btn-ghost">
                  Tell us about your facility
                </Link>
              </div>
            </div>
            <SampleRoom className="w-full max-w-md lg:max-w-none" />
          </div>
        </section>

        {/* ── What you get ── */}
        <section id="included" className="wrap mt-24 scroll-mt-24 sm:mt-32">
          <p className="eyebrow">Every subscription includes</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">What every level includes</h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {INCLUDED.map((it) => (
              <li key={it.name} className="card p-6">
                <h3 className="text-lg text-bone">{it.name}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{it.body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ── The three levels ── */}
        <section id="levels" className="wrap mt-24 scroll-mt-24 sm:mt-32">
          <p className="eyebrow">Three levels of service</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">Your team enters data daily. The level is how often we review it.</h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-3">
            {SERVICE_LEVELS.map((l) => (
              <li key={l.id} className="card p-6">
                <h3 className="text-lg text-bone">{l.name}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-bone/90">{l.reviews}</p>
                <p className="mt-1 text-[15px] leading-relaxed text-muted">{l.calls}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ── How a week runs ── */}
        <section className="wrap mt-24 sm:mt-32">
          <p className="eyebrow">How a week runs</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">Most of the review is done before the call starts</h2>
          <ol className="mt-8 grid gap-px overflow-hidden rounded-xl2 border border-line bg-line lg:grid-cols-5">
            {WEEK.map((s, i) => (
              <li key={s.who + i} className="bg-ink-panel p-5">
                <span className="font-display text-2xl font-bold text-ember">{i + 1}</span>
                <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-flare">{s.who}</p>
                <p className="mt-1.5 text-[15px] leading-relaxed text-bone/90">{s.what}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ── Advisory ── */}
        <section className="wrap mt-24 sm:mt-32">
          <div className="card grid gap-8 p-7 sm:p-9 lg:grid-cols-[1fr_1.2fr]">
            <div>
              <p className="eyebrow">Included at no additional cost</p>
              <h2 className="mt-3 text-2xl text-bone sm:text-3xl">{ADVISORY.title}</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">{ADVISORY.body}</p>
            </div>
            {/* On a phone the table would hide its last column off the edge,
                and that column is the reason the section exists. So a phone
                gets one block per service, and the table starts at sm, where
                it fits. Only one of the two is ever displayed. */}
            <ul className="min-w-0 space-y-3 sm:hidden">
              {ADVISORY.rows.map(([a, b, c]) => (
                <li key={a} className="border-b border-line/70 pb-3 last:border-b-0 last:pb-0">
                  <p className="text-sm font-semibold text-bone">{a}</p>
                  <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                    <dt className="text-muted">Flower</dt>
                    <dd className="text-bone">{b}</dd>
                    <dt className="text-muted">Clone, mom, veg</dt>
                    <dd className="text-bone">{c}</dd>
                  </dl>
                </li>
              ))}
            </ul>
            {/* min-w-0 on the grid child, or the table sets the column's minimum
                and the card overflows the phone by 55px (measured at 375). */}
            <div className="hidden min-w-0 self-start overflow-x-auto sm:block" tabIndex={0} role="region" aria-label="Service comparison table">
              <table className="tbl min-w-[420px]">
                <thead>
                  <tr>
                    <th scope="col">Service</th>
                    <th scope="col">Flower</th>
                    <th scope="col">Clone, mom, veg</th>
                  </tr>
                </thead>
                <tbody>
                  {ADVISORY.rows.map(([a, b, c]) => (
                    <tr key={a}>
                      <td className="text-muted">{a}</td>
                      <td>{b}</td>
                      <td>{c}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ── Pricing summary ── */}
        <section className="wrap mt-24 sm:mt-32">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Pricing</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Four tiers, set by lights or rooms, whichever is higher</h2>
            </div>
            <Link href="/pricing" className="btn-ghost">
              The pricing policies
            </Link>
          </div>
          <TierCards className="mt-8" />
          <div className="mt-6">
            <Estimator />
          </div>
        </section>

        {/* ── Requirements ── */}
        <section id="requirements" className="wrap mt-24 scroll-mt-24 sm:mt-32">
          <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <p className="eyebrow">What your facility needs</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Remote review is only as good as the data</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-muted">
                These are conditions, not preferences. A room we cannot read is a room we cannot manage, and finding that
                out here is cheaper than finding it out on the first call.
              </p>
            </div>
            <ul className="space-y-3">
              {REQUIREMENTS.map((r) => (
                <li key={r} className="card flex gap-3 p-5 text-[15px] leading-relaxed text-bone/90">
                  <span className="mt-2 dot dot-warn" aria-hidden="true" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Inquiry ── */}
        <section id="inquiry" className="wrap mt-24 scroll-mt-24 pb-24 sm:mt-32">
          <div className="card p-7 sm:p-9">
            <p className="eyebrow">Start here</p>
            <h2 className="mt-3 text-2xl text-bone sm:text-3xl">Tell us about your facility</h2>
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
              Lights, rooms and sensors are enough to place you in a tier and tell you whether the program fits. We
              reply by phone or email, your choice.
            </p>
            <InquiryForm owner={SITE.owner} platforms={[...SENSOR_PLATFORMS, "TrolMaster only"]} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
