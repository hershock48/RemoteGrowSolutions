import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { createFacility } from "@/app/f/actions";
import ConsultantHeader from "@/components/ConsultantHeader";
import HandOver from "@/components/HandOver";
import KeepTyped from "@/components/KeepTyped";
import NewPasscode from "@/components/NewPasscode";
import Notice from "@/components/Notice";
import OnceToken from "@/components/OnceToken";
import SubmitButton from "@/components/SubmitButton";
import { PASSCODE_MIN } from "@/lib/auth";
import { countFrom, platformFrom, theyWrote, US_ZONES } from "@/lib/consultant";
import { fmtStamp } from "@/lib/dates";
import { requireAdmin } from "@/lib/load";
import { store } from "@/lib/store";
import { LIVE_PLATFORMS, SITE } from "@/lib/site";

export const metadata: Metadata = { title: "New facility", robots: { index: false, follow: false } };

/** Each refusal of createFacility: the box it is about and what to do. */
const ERRORS: Record<string, { box: string; text: string }> = {
  name: { box: "name", text: "The facility needs a name." },
  slug: { box: "slug", text: "A sign-in name takes letters, digits and hyphens, two to forty of them." },
  taken: { box: "slug", text: "That sign-in name is taken. Choose another." },
  kept: { box: "slug", text: "The sign-in name demo is kept for the sample facility. Choose another." },
  passcode: { box: "passcode", text: `The passcode needs at least ${PASSCODE_MIN} characters.` },
  timezone: { box: "timezone", text: "That timezone is not one the system knows. Choose one from the list." },
  again: { box: "name", text: "The first send did not finish. Check the consultant home for this facility before you create it again." },
};

/**
 * Creating a facility, then handing it over. The form (blank, or filled in
 * from an inquiry) posts to createFacility. A refusal comes back here with
 * err= and the inquiry still attached; KeepTyped puts back what was typed and
 * NewPasscode the passcode. Success comes back with made=: the hand-over
 * screen, with the sign-in name and, this once, the passcode.
 */
export default async function NewFacility({ searchParams }: { searchParams: Promise<{ err?: string; from?: string; made?: string }> }) {
  const sp = await searchParams;
  await requireAdmin("/admin/facilities/new");
  const [from, made] = await Promise.all([sp.from ? store.inquiry(sp.from.slice(0, 40)) : null, sp.made ? store.facilityBySlug(sp.made.slice(0, 40)) : null]);
  const keepId = `admin:facility:${from?.id ?? "new"}`;

  if (made) {
    // The address the grower signs in at, as this request reached the site.
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? new URL(SITE.url).host;
    const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https");
    return (
      <>
        <ConsultantHeader />
        <main id="main" className="wrap flex-1 py-8 sm:py-10">
          <KeepTyped id={keepId} done />
          <p className="eyebrow">New facility</p>
          <h1 className="mt-2 text-3xl [overflow-wrap:anywhere] sm:text-4xl">{made.name} is set up</h1>
          <p className="mt-3 max-w-2xl text-[15px] text-muted">
            Read these two lines out to the grower on the phone, or copy them into a text. The passcode is stored scrambled, so this screen is the only place it shows. If it is lost, set a new one on the facility&apos;s profile.
          </p>
          <HandOver name={made.name} slug={made.slug} signIn={`${proto}://${host}/login?slug=${made.slug}`} />
          {from?.facilitySlug === made.slug && (
            <p className="mt-4 text-sm text-muted">
              {from.name}&apos;s inquiry is marked Onboarded.
            </p>
          )}
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={`/f/${made.slug}/profile`} className="btn-primary">
              Fill in the profile
            </Link>
            <Link href={`/f/${made.slug}/rooms/new`} className="btn-ghost">
              Add the first room
            </Link>
            <Link href="/admin" className="btn-ghost">
              Consultant home
            </Link>
          </div>
        </main>
      </>
    );
  }

  const err = sp.err ? ERRORS[sp.err] : undefined;
  const problem = (box: string) =>
    err?.box === box ? (
      <div id={`${box}-err`} className="mt-2">
        <Notice tone="error">{err.text}</Notice>
      </div>
    ) : null;
  const marked = (box: string) => (err?.box === box ? { "aria-invalid": true, "aria-describedby": `${box}-err` } : {});
  const platform = platformFrom(from?.sensors);
  const hint = (wrote: string) => (wrote ? <span className="hint">They wrote: {wrote}</span> : null);

  return (
    <>
      <ConsultantHeader />
      <main id="main" className="wrap flex-1 py-8 sm:py-10">
        <Link href="/admin" className="inline-block py-1.5 text-sm text-muted hover:text-flare">
          Consultant home
        </Link>
        <p className="eyebrow mt-3">New facility</p>
        <h1 className="mt-2 text-3xl sm:text-4xl">Create the account</h1>
        <p className="mt-3 max-w-2xl text-[15px] text-muted">
          The sign-in name and passcode are what you tell the grower by phone. Everything else they fill in themselves
          on the profile and room screens.
        </p>
        {from && (
          <Notice tone="info" className="mt-6 max-w-3xl">
            Filled in from {from.name}&apos;s inquiry of {fmtStamp(from.createdAt, SITE.timezone)}. Creating the facility marks the inquiry Onboarded.
          </Notice>
        )}

        <form action={createFacility} className="card mt-6 grid max-w-3xl gap-4 p-6 sm:grid-cols-2">
          <KeepTyped id={keepId} />
          <OnceToken />
          {from && <input type="hidden" name="inquiryId" value={from.id} />}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="name">
              Facility name
            </label>
            <input id="name" name="name" className="field" required maxLength={120} defaultValue={from?.facility ?? ""} {...marked("name")} />
            {problem("name")}
          </div>
          <div>
            <label className="label" htmlFor="slug">
              Sign-in name
            </label>
            <input id="slug" name="slug" className="field" maxLength={40} autoCapitalize="none" spellCheck={false} placeholder="lowercase, letters and digits" {...marked("slug")} />
            <span className="hint">Blank makes one from the facility name.</span>
            {problem("slug")}
          </div>
          <div>
            <label className="label" htmlFor="passcode">
              Passcode
            </label>
            <NewPasscode minLength={PASSCODE_MIN} invalid={err?.box === "passcode"} describedBy={err?.box === "passcode" ? "passcode-err" : undefined} />
            <span className="hint">It shows as you type, so you can read it out. It shows once more after you create the facility.</span>
            {problem("passcode")}
          </div>
          <div>
            <label className="label" htmlFor="contact">
              Head grower / contact
            </label>
            <input id="contact" name="contact" className="field" maxLength={120} defaultValue={from?.name ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="email">
              Email
            </label>
            <input id="email" name="email" type="email" className="field" maxLength={200} defaultValue={from?.email ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="phone">
              Phone
            </label>
            <input id="phone" name="phone" type="tel" className="field" maxLength={40} defaultValue={from?.phone ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="state">
              State
            </label>
            <input id="state" name="state" className="field" maxLength={60} defaultValue={from?.state || "Michigan"} />
          </div>
          <div>
            <label className="label" htmlFor="flowerRooms">
              Flower rooms
            </label>
            <input id="flowerRooms" name="flowerRooms" type="number" inputMode="numeric" min={0} className="field" defaultValue={countFrom(from?.rooms)} />
            {hint(theyWrote(from?.rooms))}
          </div>
          <div>
            <label className="label" htmlFor="lightsTotal">
              Flowering lights
            </label>
            <input id="lightsTotal" name="lightsTotal" type="number" inputMode="numeric" min={0} className="field" defaultValue={countFrom(from?.lights)} />
            {hint(theyWrote(from?.lights))}
          </div>
          <div>
            <label className="label" htmlFor="timezone">
              Timezone
            </label>
            <select id="timezone" name="timezone" className="field" defaultValue={SITE.timezone} {...marked("timezone")}>
              {US_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.label}
                </option>
              ))}
            </select>
            <span className="hint">Any other zone can be set on the profile.</span>
            {problem("timezone")}
          </div>
          <div>
            <label className="label" htmlFor="platform">
              Sensor platform
            </label>
            <select id="platform" name="platform" className="field" defaultValue={platform}>
              <option value="">Not known yet</option>
              {LIVE_PLATFORMS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            {from?.sensors && from.sensors !== platform ? hint(from.sensors) : <span className="hint">It is added to the profile&apos;s sensor list.</span>}
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="intakeNote">
              Notes for you
            </label>
            <textarea id="intakeNote" name="intakeNote" className="field" maxLength={3000} defaultValue={from?.note ?? ""} />
            <span className="hint">{from ? "These come from the inquiry. " : ""}They show on the facility&apos;s profile, to you only.</span>
          </div>
          <div className="sm:col-span-2">
            <SubmitButton pendingText="Creating…">Create facility</SubmitButton>
          </div>
        </form>
      </main>
    </>
  );
}
