import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Notice from "@/components/Notice";
import PasscodeField from "@/components/PasscodeField";
import SubmitButton from "@/components/SubmitButton";
import { clientLogin } from "@/app/actions";
import { clientSlug, isClientOf, isDemoDeployment } from "@/lib/auth";
import { DEMO_PASSCODE, DEMO_PEOPLE, DEMO_SLUG } from "@/lib/demo";
import { q, SLUG } from "@/lib/forms";
import { facilityOf, facilityPath, GROWER_LIMITS, leftLine, readCount, waitLine } from "@/lib/signin";
import { store } from "@/lib/store";

export const metadata: Metadata = {
  title: "Client sign in",
  description: "Sign in to your facility's dashboard.",
  robots: { index: false, follow: false },
};

type Param = string | string[] | undefined;
type SP = Promise<{ slug?: Param; err?: Param; next?: Param; left?: Param; wait?: Param }>;
const one = (v: Param) => (typeof v === "string" ? v : undefined);

export default async function Login({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const slug = one(sp.slug);
  const err = one(sp.err);
  const next = one(sp.next);
  // A grower who is signed in and taps Client sign in goes to their facility.
  // Not when the address names another facility or carries an error: a grower
  // must still be able to reach a second facility's door.
  if (!err) {
    const mine = await clientSlug();
    const f = mine && (!slug || slug.toLowerCase() === mine) ? await store.facilityBySlug(mine) : null;
    if (f && (await isClientOf(f))) redirect(next && facilityPath(next, f.slug) ? next : `/f/${f.slug}`);
  }
  const demo = isDemoDeployment();
  const wrong = err === "no";
  const slow = err === "slow";
  const left = readCount(sp.left, GROWER_LIMITS.door.max);
  const wait = readCount(sp.wait, 60);
  // The consultant's door keeps the page this sign-in was going to lead to.
  const lower = slug?.toLowerCase() ?? "";
  const back = next && facilityOf(next) ? next : SLUG.test(lower) ? `/f/${lower}` : undefined;
  return (
    <>
      <Nav />
      <main id="main" className="wrap flex-1 pb-24 pt-14 sm:pt-20">
        <div className="card mx-auto max-w-md p-7 sm:p-9">
          <p className="eyebrow">Client sign in</p>
          <h1 className="mt-3 text-2xl text-bone sm:text-3xl">Your facility</h1>
          <p className="mt-2 text-[15px] text-muted">Your consultant gave you a sign-in name and a passcode by phone.</p>
          {/* Drawn afresh after each answer, so the passcode box takes focus again and the new sentence is read out. */}
          <form key={`${err ?? ""}-${left ?? ""}-${wait ?? ""}`} action={clientLogin} className="mt-6 space-y-4">
            {slow && (
              <Notice tone="error">
                Too many wrong tries, so the passcode was not checked. {waitLine(wait)}
              </Notice>
            )}
            {demo && (
              <p className="rounded-lg border border-line bg-ink px-4 py-3 text-sm text-muted">
                Demo deployment, sample data that resets on its own. Sign-in name <code className="text-bone">{DEMO_SLUG}</code>, passcode{" "}
                <code className="text-bone">{DEMO_PASSCODE}</code>. To sign in as one of its crew by name, use <code className="text-bone">{DEMO_PEOPLE[0].passcode}</code>.
              </p>
            )}
            {next && <input type="hidden" name="next" value={next} />}
            <div>
              <label className="label" htmlFor="slug">
                Sign-in name
              </label>
              <input
                id="slug"
                name="slug"
                className="field"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                defaultValue={slug ?? (demo ? DEMO_SLUG : "")}
                required
                maxLength={120}
                aria-invalid={wrong || undefined}
                aria-describedby={wrong ? "slug-hint login-err" : "slug-hint"}
              />
              <span id="slug-hint" className="hint">
                Your facility&apos;s name works too.
              </span>
            </div>
            <div>
              <label className="label" htmlFor="passcode">
                Passcode
              </label>
              <PasscodeField
                id="passcode"
                name="passcode"
                autoComplete="current-password"
                required
                maxLength={200}
                autoFocus={wrong}
                aria-invalid={wrong || undefined}
                aria-describedby={wrong ? "login-err" : undefined}
              />
              {wrong && (
                <span id="login-err" className="error">
                  That sign-in name and passcode do not match. {leftLine(left, wait)}
                </span>
              )}
            </div>
            <SubmitButton className="btn-primary w-full" pendingText="Signing in…">
              Sign in
            </SubmitButton>
          </form>
          <p className="mt-6 text-sm">
            <Link href={`/admin/login${q({ next: back })}`} className="hit group py-1 text-muted">
              Consultant?{" "}
              <span className="font-semibold text-bone underline decoration-line underline-offset-4 group-hover:text-flare">Sign in here</span>
            </Link>
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}
