import Link from "next/link";
import { fmtDay } from "@/lib/dates";
import type { Checkin } from "@/lib/types";

/**
 * The canopy videos and photos of a run, newest first, each on the day it was
 * taken (Jake, 2026-11-27: "A tab for uploaded cultivation videos. Have older
 * cultivation videos as you scroll down that you can click and view in order,
 * newest first. Gets logged at end of run and stored in history.").
 *
 * A video was only ever reachable inside its day's entry, which meant scrolling
 * a page of readings to find last Tuesday's. This is the same files, in one
 * place. `preload="none"` on every player: a list of forty days must not start
 * forty downloads on a grow room's wifi.
 *
 * `limit` keeps the room page short; `moreHref` is where the rest are.
 */
export const hasMedia = (c: Checkin) => !!c.videoUrl || !!c.photoUrl;

export default function MediaList({ entries, limit, moreHref, emptyText }: { entries: Checkin[]; limit?: number; moreHref?: string; emptyText: string }) {
  const all = entries.filter(hasMedia).sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
  if (!all.length) return <p className="card px-5 py-4 text-sm text-muted">{emptyText}</p>;
  const shown = limit ? all.slice(0, limit) : all;
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((c) => (
          <li key={c.id} className="card min-w-0 p-4">
            <h3 className="font-display text-base font-bold text-bone">
              {c.dayOfFlower !== undefined ? `Day ${c.dayOfFlower}` : fmtDay(c.day)}
              <span className="ml-2 text-sm font-normal text-muted">{fmtDay(c.day, { weekday: "short", month: "short", day: "numeric" })}</span>
            </h3>
            {c.videoUrl ? (
              <>
                <video controls preload="none" playsInline src={c.videoUrl} className="mt-2 aspect-video w-full rounded-lg border border-line bg-black" aria-label={`Canopy video, ${fmtDay(c.day)}`} />
                <a href={c.videoUrl} target="_blank" rel="noopener" className="mt-1 inline-block text-sm text-flare hover:underline">
                  Open the video on its own
                </a>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">No video on this day.</p>
            )}
            {c.photoUrl && (
              <a href={c.photoUrl} target="_blank" rel="noopener" className="ml-0 mt-1 block text-sm text-flare hover:underline">
                Canopy photo
              </a>
            )}
          </li>
        ))}
      </ul>
      {limit && all.length > limit && moreHref && (
        <p className="mt-3 text-sm text-muted">
          Showing the latest {limit} of {all.length}.{" "}
          <Link href={moreHref} className="font-semibold text-flare hover:underline">
            See all of them
          </Link>
        </p>
      )}
    </>
  );
}
