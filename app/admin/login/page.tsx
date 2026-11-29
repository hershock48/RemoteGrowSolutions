import type { Metadata } from "next";
import Link from "next/link";
import Notice from "@/components/Notice";
import PasscodeField from "@/components/PasscodeField";
import SubmitButton from "@/components/SubmitButton";
import { adminLogin } from "@/app/actions";
import { adminPasscode, DEMO_ADMIN, usesDemoAdmin } from "@/lib/auth";
import { q } from "@/lib/forms";
import { ADMIN_LIMITS, facilityOf, leftLine, readCount, waitLine } from "@/lib/signin";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Consultant sign in", robots: { index: false, follow: false } };

type Param = string | string[] | undefined;
const one = (v: Param) => (typeof v === "string" ? v : undefined);

export default async function AdminLogin({ searchParams }: { searchParams: Promise<{ err?: Param; next?: Param; left?: Param; wait?: Param }> }) {
  const sp = await searchParams;
  const err = one(sp.err);
  const next = one(sp.next);
  const closed = adminPasscode() === null;
  const demo = usesDemoAdmin();
  const wrong = err === "no";
  const slow = err === "slow";
  const left = readCount(sp.left, ADMIN_LIMITS.door.max);
  const wait = readCount(sp.wait, 60);
  // A grower sent here from a facility page goes to their own door with the same way back.
  const facility = next ? facilityOf(next) : null;
  return (
    <main id="main" className="wrap flex flex-1 items-center justify-center py-16">
      <div className="card w-full max-w-sm p-7">
        <p className="eyebrow">{SITE.short} · consultant</p>
        <h1 className="mt-3 text-2xl text-bone">Sign in</h1>
        {closed ? (
          <p className="mt-4 text-sm text-muted">
            The consultant side is not set up on this deployment. Set RGS_ADMIN_PASSCODE in the hosting dashboard, at
            least four characters, and this page becomes the door.
          </p>
        ) : (
          // Drawn afresh after each answer, so the passcode box takes focus again and the new sentence is read out.
          <form key={`${err ?? ""}-${left ?? ""}-${wait ?? ""}`} action={adminLogin} className="mt-6 space-y-4">
            {slow && (
              <Notice tone="error">
                Too many wrong tries, so the passcode was not checked. {waitLine(wait)}
              </Notice>
            )}
            {demo && (
              <p className="rounded-lg border border-line bg-ink px-4 py-3 text-sm text-muted">
                Demo deployment, sample data that resets on its own. The passcode is <code className="text-bone">{DEMO_ADMIN}</code>.
              </p>
            )}
            <input type="hidden" name="next" value={next ?? "/admin"} />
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
                  That is not the passcode. {leftLine(left, wait)}
                </span>
              )}
            </div>
            <SubmitButton className="btn-primary w-full" pendingText="Signing in…">
              Sign in
            </SubmitButton>
          </form>
        )}
        <p className="mt-5 flex flex-wrap gap-x-5 gap-y-3 text-xs text-muted">
          <Link href={`/login${q({ slug: facility ?? undefined, next: facility ? next : undefined })}`} className="hit py-1 hover:text-flare">
            Grower? Sign in here
          </Link>
          <Link href="/" className="hit py-1 hover:text-flare">
            Back to the public site
          </Link>
        </p>
      </div>
    </main>
  );
}
