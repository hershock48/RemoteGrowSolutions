import Link from "next/link";
import { logout } from "@/app/actions";
import { whoFor, type Viewer } from "@/lib/auth";
import { loadChecklist } from "@/lib/board";
import { todayIn } from "@/lib/dates";
import { badge, canSetup } from "@/lib/people";
import { openByRoom } from "@/lib/plan";
import type { Backend } from "@/lib/store";
import type { Facility } from "@/lib/types";
import { SITE } from "@/lib/site";
import ScrollCue from "./ScrollCue";
import ShellInsets from "./ShellInsets";
import StatusMark from "./StatusMark";

/**
 * The chrome for every signed-in screen: the facility's name, the tabs, who
 * is signed in, and the storage state. None of the marketing header, all of
 * its tokens. Nothing in it prints.
 *
 * THE TABS. There was a calendar tab and a check-in tab; Jake asked for both
 * to go (2026-11-16): what is due lives under the room it belongs to, and a
 * grower is told about it by one quiet line at the bottom of the screen. The
 * check-in tab is still gone. The calendar tab came back on 2026-11-28, at
 * Kevin's instruction after Jake's planning notes of 2026-11-27 asked for a
 * facility-wide calendar; app/f/[slug]/calendar/page.tsx has the whole story.
 * Dated work still sits under its room as well.
 *
 * Storage state is said two ways. A deployment with NO durable store gets a
 * band on every consultant screen, because that is a real fault. The
 * laptop's development store gets a small dot in the header with a title,
 * because that is a fact, not a fault.
 *
 * WHAT THE DEMO BAND HAS TO ADMIT. With no database each server instance
 * seeds its own in-memory copy of the demo. Signed in to the deployed demo on
 * 2026-11-16: a saved entry never appeared on the room page, and a ticked
 * task showed unticked on the page that came back and ticked on the next
 * load, because the save and the page were answered by different instances.
 * Locally there is one instance, so this cannot be seen there. The band says
 * so in plain words, since a grower who enters data and sees nothing change
 * will otherwise conclude the product is broken.
 *
 * THE HEADER is one row from 1024px whatever the facility is called: the
 * name gives up its tail (the whole name is its title), the tabs never
 * shrink. Below that the tabs take their own rows, a grid of four columns on
 * a phone so the seven sit in tidy columns instead of a ragged wrap. It is
 * sticky only from 1024px, where the screen can spare the height.
 *
 * THE OPEN-TODAY LINE counts from the checklist (lib/board.ts), the same
 * computation as the room cards. It stays one line that scrolls sideways:
 * the edge that hides rooms fades out, and the count opens Home's flower
 * rooms, where every room's list is. It is off on the entry page, which has
 * a save bar of its own at the foot of the screen.
 */
const TABS: { href: string; label: string }[] = [
  { href: "", label: "Home" },
  { href: "/rooms", label: "Rooms" },
  { href: "/calendar", label: "Calendar" },
  { href: "/guide", label: "Guide" },
  { href: "/reports", label: "Reports" },
  { href: "/notes", label: "Call notes" },
  { href: "/profile", label: "Profile" },
];

export default async function Shell({
  facility,
  viewer,
  backend,
  current,
  openToday = true,
  children,
}: {
  facility: Facility;
  viewer: Viewer;
  backend: Backend;
  current: string;
  /** false on a page with its own bar at the foot of the screen (the entry form). */
  openToday?: boolean;
  children: React.ReactNode;
}) {
  const base = `/f/${facility.slug}`;
  // Who is signed in (lib/people.ts): their name in the corner, and no Profile tab for the crew, who cannot open it.
  const who = (await whoFor(facility)) ?? { viewer };
  const tabs = canSetup(who, facility) ? TABS : TABS.filter((t) => t.href !== "/profile");
  // The grower's prompt. Loaded through the request cache, so a page that
  // already asked for the board pays nothing for this.
  const list = viewer === "client" && openToday ? await loadChecklist(facility.id, todayIn(facility.timezone)) : null;
  const { open, total: inRooms } = openByRoom(list?.rooms ?? []);
  // The grower's own items for the whole facility (a call's action items,
  // mostly) belong to no room's list, so they get their own place on the line.
  const facilityDue = list?.facilityDue ?? 0;
  const total = inRooms + facilityDue;

  return (
    <>
      <header data-shell className="z-30 border-b border-line bg-ink/95 backdrop-blur lg:sticky lg:top-0 print:hidden">
        <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-0 py-1 lg:flex-nowrap lg:py-2">
          {/* Below 1024px the brand shares its row with Sign out and takes what
              is left of it; from 1024px it gives way before the tabs do. Only
              the facility name gives way, so on a phone, where the name is not
              shown, the brand keeps its width. The box takes the space and the
              link inside stays the width of its words, so a tap on the empty
              part of the row goes nowhere. */}
          <div className="flex flex-1 sm:min-w-0 lg:flex-initial">
            <Link href={viewer === "rgs" ? "/admin" : base} className="flex items-baseline gap-2 py-2 no-underline sm:min-w-0">
              <span className="whitespace-nowrap font-display text-base font-bold tracking-tight text-bone">{SITE.short}</span>
              {/* The longer name of 2026-11-16 leaves no room for the facility beside it on a phone; every page there opens with it anyway. */}
              <span title={facility.name} className="hidden min-w-0 truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-muted sm:block">
                {facility.name}
              </span>
            </Link>
          </div>
          {/* On a phone the tabs take two rows of four columns so none is
              hidden, and the header scrolls away with the page; it only
              sticks where the screen can spare the height. */}
          <nav
            aria-label="Facility"
            className="order-3 grid w-full grid-cols-[repeat(4,auto)] justify-between justify-items-start gap-x-3 sm:flex sm:flex-wrap sm:justify-start sm:gap-x-4 lg:order-none lg:w-auto lg:flex-none lg:flex-nowrap"
          >
            {tabs.map((t) => {
              const active = current === t.href;
              return (
                <Link
                  key={t.href}
                  href={`${base}${t.href}`}
                  aria-current={active ? "page" : undefined}
                  className={`whitespace-nowrap border-b-2 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] min-[360px]:text-[12px] min-[360px]:tracking-[0.1em] ${
                    active ? "border-flare text-flare" : "border-transparent text-muted hover:text-bone"
                  }`}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-4 text-xs text-muted">
            {backend === "pglite-file" && viewer === "rgs" && (
              <span className="flex items-center gap-1.5" title="Development store: an embedded Postgres in .data/ on this computer.">
                <span className="dot dot-info" aria-hidden="true" />
                <span className="sr-only">Development store on this computer.</span>
                <span aria-hidden="true">dev store</span>
              </span>
            )}
            {/* On a phone the header has room for a name only: a person signed in by name sees it there, since the entry they save is filed under it. */}
            {"person" in who && who.person && <span className="max-w-[7.5rem] truncate sm:hidden">{who.person.name}</span>}
            <span className="hidden max-w-[14rem] truncate sm:inline">{badge(who, facility)}</span>
            <form action={logout}>
              <button type="submit" className="py-2 font-semibold hover:text-bone">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" className={`wrap flex-1 py-8 sm:py-10 ${total > 0 ? "pb-20 sm:pb-20" : ""}`}>
        {backend === "pglite-memory" && (
          <p className="warn-band mb-6 print:hidden" role="status">
            {viewer === "rgs"
              ? "Demo with no database attached. Every screen can be looked at, but what you enter or tick here often will not show afterward: the hosting runs several copies of the site and each keeps its own sample data. Attach a Postgres database (Vercel > Storage > Neon) and entries hold."
              : "Demo with sample data. You can look at every screen, but what you enter or tick here may not show afterward. That is the demo, not the product: entries hold once the site has its database."}
          </p>
        )}
        {children}
      </main>
      {total > 0 && (
        <aside aria-label="Open today" data-open-today className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ink/95 backdrop-blur print:hidden">
          {/* Each link reaches into the row's padding, so the whole height of
              the line is its target while the line stays as slim as before.
              The focus ring is drawn inside the link, where the row cannot
              clip it. */}
          <ScrollCue className="wrap no-scrollbar flex items-center gap-x-4 overflow-x-auto whitespace-nowrap py-2 text-xs text-muted">
            <Link
              href={`${base}#flower-rooms`}
              aria-label={`${total} open today, all rooms`}
              className="-mx-2 -my-2 flex shrink-0 items-center gap-1.5 px-2 py-3.5 hover:text-bone focus-visible:outline-offset-[-2px]"
            >
              <StatusMark tone="warn" label="" size={10} />
              {total} open
            </Link>
            {open.map((r) => (
              <Link
                key={r.id}
                href={`${base}/rooms/${r.id}#tasks`}
                aria-label={`${r.name}, ${r.n} open`}
                className="-mx-2 -my-2 shrink-0 px-2 py-3.5 font-semibold text-bone hover:text-flare focus-visible:outline-offset-[-2px]"
              >
                {r.name} <span className="font-normal text-muted">{r.n}</span>
              </Link>
            ))}
            {facilityDue > 0 && (
              <Link
                href={`${base}#facility-dates`}
                aria-label={`Facility, ${facilityDue} open`}
                className="-mx-2 -my-2 shrink-0 px-2 py-3.5 font-semibold text-bone hover:text-flare focus-visible:outline-offset-[-2px]"
              >
                Facility <span className="font-normal text-muted">{facilityDue}</span>
              </Link>
            )}
          </ScrollCue>
        </aside>
      )}
      <ShellInsets />
    </>
  );
}
