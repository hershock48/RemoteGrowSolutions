"use client";

import { useEffect, useRef, useState } from "react";

/**
 * "On this page" for a long page. Below lg it sticks to the top of the
 * screen as one row that scrolls sideways (the header scrolls away there),
 * so Tasks, Entries or the run are one tap away from anywhere on the room
 * page, which runs to 26 screens on a phone. From lg it is a plain row: the
 * site header sticks there instead.
 *
 * The section on screen is marked (aria-current="location") and its link is
 * kept in view in the row. The fade at the row's right edge says more links
 * are there, and goes once the row is scrolled to its end.
 */
export default function SectionNav({ links }: { links: [string, string][] }) {
  const nav = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const sections = links.map(([href]) => document.getElementById(href.slice(1))).filter((s): s is HTMLElement => !!s);
    let frame = 0;
    const measure = () => {
      frame = 0;
      // The section whose top has gone past a line under this row: no higher
      // than where a link lands a section (scroll-mt-28, 112px). At the foot
      // of the page the last section counts, though its top cannot get there.
      const line = Math.max(el.getBoundingClientRect().bottom + 32, 120);
      let at: string | null = null;
      for (const s of sections) if (s.getBoundingClientRect().top <= line) at = s.id;
      const foot = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (foot && sections.length && sections[sections.length - 1].getBoundingClientRect().top < window.innerHeight) at = sections[sections.length - 1].id;
      setCurrent(at);
      setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    el.addEventListener("scroll", soon, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
      el.removeEventListener("scroll", soon);
    };
  }, [links]);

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
      // A frame later, once the browser has scrolled the control into view.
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

  // Keep the marked link in view in the row, without moving the page. Above
  // the first section the row goes back to its start.
  useEffect(() => {
    const el = nav.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const link = current ? el.querySelector<HTMLElement>(`a[href="#${current}"]`) : null;
    if (!link) {
      el.scrollTo({ left: 0 });
      return;
    }
    // The row is sticky, so it is the link's offset parent.
    const left = link.offsetLeft;
    if (left < el.scrollLeft || left + link.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.max(0, left - 20) });
  }, [current]);

  return (
    <nav
      ref={nav}
      aria-label="On this page"
      className={`no-scrollbar sticky top-0 z-20 -mx-5 mt-5 flex gap-x-5 overflow-x-auto whitespace-nowrap border-b border-line bg-ink/95 px-5 text-[12px] font-semibold uppercase tracking-[0.1em] text-muted backdrop-blur sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:flex-wrap lg:gap-y-1 lg:overflow-visible lg:whitespace-normal lg:bg-transparent lg:px-0 lg:backdrop-blur-none lg:[mask-image:none] ${more ? "[mask-image:linear-gradient(to_right,#000_80%,transparent)]" : ""}`}
    >
      {links.map(([href, label]) => {
        const on = current === href.slice(1);
        return (
          <a key={href} href={href} aria-current={on ? "location" : undefined} className={`-mb-px shrink-0 border-b-2 py-2.5 hover:text-bone ${on ? "border-flare text-bone" : "border-transparent"}`}>
            {label}
          </a>
        );
      })}
    </nav>
  );
}
