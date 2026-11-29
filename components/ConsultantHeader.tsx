import Link from "next/link";
import { logout } from "@/app/actions";
import SubmitButton from "./SubmitButton";
import { SITE } from "@/lib/site";

/**
 * The consultant's own header, on the consultant home and the new-facility
 * page: the way home, the public site and Sign out. Not in app/admin/layout,
 * which also wraps the sign-in page. A facility's screens have their own
 * (components/Shell.tsx).
 *
 * One row at 320: on a phone the public-site link is the one word "Site",
 * and the word "consultant" shows from 410 px, where all of it fits.
 */
export default function ConsultantHeader() {
  return (
    <header className="border-b border-line print:hidden">
      <div className="wrap flex items-center gap-x-3 py-1 sm:gap-x-4">
        <Link href="/admin" className="flex items-baseline gap-2 py-2.5 no-underline">
          <span className="whitespace-nowrap font-display text-base font-bold text-bone">{SITE.short}</span>
          <span className="hidden text-[10px] font-semibold uppercase tracking-[0.16em] text-muted min-[410px]:inline">consultant</span>
        </Link>
        <Link href="/" className="hit py-2.5 text-xs font-semibold text-muted hover:text-bone">
          {/* Read as "Public site" at every width. The one word is narrow, so its hit area grows to 44px. */}
          <span className="max-sm:sr-only">Public </span>
          <span className="max-sm:capitalize">site</span>
        </Link>
        <form action={logout} className="ml-auto">
          <SubmitButton className="py-2.5 text-xs font-semibold text-muted hover:text-bone" pendingText="Signing out…">
            Sign out
          </SubmitButton>
        </form>
      </div>
    </header>
  );
}
