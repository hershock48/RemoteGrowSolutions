"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

/**
 * A room's page as tabs. Until 2026-12-22 the page was one scroll of ten
 * sections, 26 screens on a phone, with a row of links that jumped down it
 * (SectionNav). The review Jake sent through Kevin asked for the links to be
 * real tabs, so one part of the room is on screen at a time.
 *
 * Every panel is in the page the server sends, and one shows at a time
 * (app/globals.css, [data-room-tabs]). So nothing about loading changed, a
 * printed page still has all of it, and every link that was written against
 * the long page keeps working: a link to #entries, #run or #chart-temp opens
 * the tab that holds that id and then goes to it. The forms on the page
 * redirect to those ids after a save, which is how a save lands back on the
 * tab it was made from.
 *
 * Below lg the row sticks to the top of the screen and scrolls sideways, as
 * the row of links did. The tab that is open is marked aria-current.
 */
export default function RoomTabs({ tabs, initial, children }: { tabs: [string, string][]; initial: string; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(initial);
  const [more, setMore] = useState(false);

  // The address names an id: open the tab that holds it, then go to it.
  useEffect(() => {
    let frame = 0;
    const go = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      const panel = el?.closest<HTMLElement>("[data-panel]");
      const tab = panel?.dataset.panel;
      if (!el || !panel || !tab || !body.current?.contains(panel)) return;
      setActive(tab);
      // A panel's own id is its tab: the page stays where it is. Anything
      // inside one is gone to, a frame after the panel is on screen.
      if (el === panel) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => el.scrollIntoView());
      });
    };
    go();
    window.addEventListener("hashchange", go);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", go);
    };
  }, []);

  // The fade at the row's right edge says more tabs are there.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("resize", soon);
    el.addEventListener("scroll", soon, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", soon);
      el.removeEventListener("scroll", soon);
    };
  }, []);

  // While the row is stuck to the top, a control that takes focus under it
  // (Shift+Tab up the page) is scrolled clear of it, so focus is never hidden.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    let frame = 0;
    const onFocus = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof Element) || el.contains(t)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (getComputedStyle(el).position !== "sticky") return;
        const row = el.getBoundingClientRect();
        const r = t.getBoundingClientRect();
        if (r.top < row.bottom && r.bottom > row.top) window.scrollBy({ top: r.top - row.bottom - 8 });
      });
    };
    document.addEventListener("focusin", onFocus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);

  // Keep the open tab's name in view in the row, without moving the page.
  useEffect(() => {
    const el = nav.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const link = el.querySelector<HTMLElement>(`a[href="#${active}"]`);
    if (!link) return;
    const left = link.offsetLeft;
    if (left < el.scrollLeft || left + link.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.max(0, left - 20) });
  }, [active]);

  const pick = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    // A new tab or window is the browser's to open.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setActive(id);
    window.history.replaceState(null, "", `#${id}`);
    // Deep in a long tab, the next one starts at its top, under the row.
    const row = nav.current;
    const b = body.current;
    if (!row || !b) return;
    const sticky = getComputedStyle(row).position === "sticky";
    const top = b.getBoundingClientRect().top;
    // scrollIntoView keeps clear of the signed-in header (app/globals.css), and
    // the panels keep clear of this row while it is stuck.
    if (top < (sticky ? row.offsetHeight : 64)) (sticky ? b : row).scrollIntoView();
  };

  return (
    <>
      <nav
        ref={nav}
        aria-label="Parts of this room"
        className={`no-scrollbar sticky top-0 z-20 -mx-5 mt-5 flex gap-x-5 overflow-x-auto whitespace-nowrap border-b border-line bg-ink/95 px-5 text-[12px] font-semibold uppercase tracking-[0.1em] text-muted backdrop-blur sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:flex-wrap lg:gap-y-1 lg:overflow-visible lg:whitespace-normal lg:bg-transparent lg:px-0 lg:backdrop-blur-none lg:[mask-image:none] ${more ? "[mask-image:linear-gradient(to_right,#000_80%,transparent)]" : ""}`}
      >
        {tabs.map(([id, label]) => {
          const on = active === id;
          return (
            <a key={id} href={`#${id}`} onClick={(e) => pick(e, id)} aria-current={on ? "page" : undefined} className={`-mb-px shrink-0 border-b-2 py-2.5 hover:text-bone ${on ? "border-flare text-bone" : "border-transparent"}`}>
              {label}
            </a>
          );
        })}
      </nav>
      <div ref={body} data-room-tabs="" data-active={active}>
        {children}
      </div>
    </>
  );
}
