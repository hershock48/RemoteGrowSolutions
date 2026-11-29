import Link from "next/link";
import { NAV, SITE } from "@/lib/site";

/**
 * The public header. Brand and sign-in share the top row at every width; the
 * section links sit beside them on a wide screen and drop to their own row
 * on a phone, where four stacked links down the right edge read as a broken
 * layout. Below lg the brand is the short name, as on every signed-in screen:
 * the full name is too wide to leave the button room beside it on a phone
 * (it took a row of its own, three rows in all). The hero and the footer
 * carry the full name. Logged-in screens have their own chrome
 * (components/Shell.tsx).
 */
export default function Nav() {
  return (
    <header className="border-b border-line/70">
      <div className="wrap flex flex-wrap items-center gap-x-4 gap-y-1 py-3 sm:gap-x-6">
        <Link href="/" className="flex items-baseline gap-2 py-2 no-underline">
          <span className="whitespace-nowrap font-display text-base font-bold tracking-tight text-bone sm:text-lg lg:hidden">{SITE.short}</span>
          <span className="hidden font-display text-lg font-bold tracking-tight text-bone lg:inline">{SITE.name}</span>
        </Link>
        <Link href="/login" className="btn-small ml-auto sm:order-last">
          Client sign in
        </Link>
        {/* gap-x-3 on a phone: with gap-x-5 the four links need 339px and wrapped to two rows at 360 and 375. */}
        <nav aria-label="Primary" className="flex w-full flex-wrap items-center gap-x-3 gap-y-0 sm:w-auto sm:flex-1 sm:gap-x-5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="py-2 text-[13px] font-semibold text-muted hover:text-flare">
              {n.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
