import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/Shell";
import LineChart, { Legend } from "@/components/LineChart";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { flowerDay, fmtShortDate } from "@/lib/dates";
import { MIN_SPAN, runReadings, strainKey } from "@/lib/series";
import type { Series } from "@/lib/chart";
import type { Cycle, Room } from "@/lib/types";

/** The facility's name in the tab, behind the same door as the page, so a signed-out visitor never sees it. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { facility } = await requireFacility(slug);
  return { title: `Compare runs - ${facility.name}` };
}

const SLOTS = ["primary", "secondary", "third", "fourth"] as const;
/** Finished runs offered per strain, newest first, beside every run that is on. */
const FINISHED_PER_STRAIN = 3;

const list = (v?: string | string[]) => (Array.isArray(v) ? v : v ? [v] : []);

/**
 * Run against run: this run of a strain beside the last run of the same
 * strain, or two rooms on the same day, with runoff EC, runoff percent and
 * feed EC overlaid on the flower-day axis. Up to four. A plain GET form, so
 * a comparison is a URL that can be sent.
 *
 * Until 2026-11-28 it picked rooms and took each room's newest run, so a
 * finished run could never be drawn (Flower 01's Gelato 41, whose runoff EC
 * "ran high from day 35", could not be set beside Flower 02's). It takes
 * runs now: ?run=<run id>. ?r=<room id>, which links made before then carry,
 * still means that room's newest run.
 */
export default async function Compare({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string | string[]; run?: string | string[] }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await requireFacility(slug);
  const [rooms, cycles, withEntries] = await Promise.all([store.rooms(facility.id), store.cycles(facility.id), store.runsWithEntries(facility.id)]);
  const base = `/f/${facility.slug}`;
  const flower = rooms.filter((r) => r.kind === "flower" && !r.archivedAt);
  const roomOf = (c: Cycle) => flower.find((r) => r.id === c.roomId)!;
  const runs = cycles.filter((c) => flower.some((r) => r.id === c.roomId));
  const newest = (roomId: string) => runs.filter((c) => c.roomId === roomId).sort((a, b) => b.flipDate.localeCompare(a.flipDate))[0];

  const asked = [...list(sp.run).map((id) => runs.find((c) => c.id === id)), ...list(sp.r).map(newest)].filter((c): c is Cycle => !!c);
  const unique = [...new Map(asked.map((c) => [c.id, c])).values()];
  const chosen = (unique.length ? unique : flower.slice(0, 2).map((r) => newest(r.id)).filter((c): c is Cycle => !!c)).slice(0, 4);
  const dropped = unique.length - chosen.length;

  const ends = (c: Cycle) => (c.status === "harvested" && c.harvestedOn ? c.harvestedOn : today);
  const when = (c: Cycle) => (c.status === "active" ? `on now, day ${flowerDay(c.flipDate, today) ?? 0}` : `${fmtShortDate(c.flipDate, today)} to ${fmtShortDate(ends(c), today)}`);

  if (runs.length < 2) {
    const only = runs[0];
    return (
      <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
        <Head base={base} />
        <div className="card mt-6 max-w-2xl px-5 py-4 text-[15px] text-bone">
          {flower.length === 0 ? (
            <p>Comparing needs a flower room with runs. This facility has no flower room yet.</p>
          ) : only ? (
            <p>
              Comparing needs two runs. The only one so far is {roomOf(only).name}&apos;s {only.genetic || "run"}, {when(only)}. A finished run can be set beside the next one.
            </p>
          ) : (
            <p>Comparing needs two runs, and no flower room has started one yet. A run starts on the room&apos;s page when the room flips.</p>
          )}
          <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {flower.length === 0 ? (
              <Link href={`${base}/rooms/new`} className="inline-flex min-h-[24px] items-center font-semibold text-flare hover:underline">
                Add a room
              </Link>
            ) : (
              flower.slice(0, 4).map((r) => (
                <Link key={r.id} href={`${base}/rooms/${r.id}#run`} className="inline-flex min-h-[24px] items-center font-semibold text-flare hover:underline">
                  Open {r.name}
                </Link>
              ))
            )}
          </p>
        </div>
      </Shell>
    );
  }

  const picked = await Promise.all(
    chosen.map(async (cycle, i) => {
      const room = roomOf(cycle);
      const rs = runReadings(await store.checkinsForRun(room.id, cycle.id, cycle.flipDate, ends(cycle)), cycle);
      const label = `${room.name}, ${cycle.genetic || "run"} (${when(cycle)})`;
      const line = (k: "runoffEc" | "runoffPct" | "feedEc", minSpan: number): Series => ({
        name: label,
        slot: SLOTS[i],
        dots: true,
        minSpan,
        points: rs.filter((x) => typeof x.c[k] === "number").map((x) => ({ x: x.day, y: x.c[k] as number })),
      });
      return { room, cycle, ec: line("runoffEc", MIN_SPAN.ec), pct: line("runoffPct", MIN_SPAN.pct), feed: line("feedEc", MIN_SPAN.ec) };
    })
  );
  // The ceiling and the bands are the first run's room's, as the page says.
  // A ceiling from another room judged the first room's dots by the wrong line.
  const first: Room | undefined = picked[0]?.room;
  const ceiling = first?.targets.runoffEcMax;
  const ecAll = picked.map((p, i) => (i === 0 && ceiling !== undefined ? { ...p.ec, ceiling } : p.ec));
  const pctAll = picked.map((p, i) => (i === 0 ? { ...p.pct, band: p.room.targets.runoffPct } : p.pct));
  const feedAll = picked.map((p, i) => (i === 0 && p.room.targets.feedEc ? { ...p.feed, band: p.room.targets.feedEc } : p.feed));

  // The picker: every run of a strain together, the strains with a run on
  // first. Runs with no genetic share one group, as the runs of a strain do.
  const groups = new Map<string, { key: string; name: string; runs: Cycle[] }>();
  for (const c of [...runs].sort((a, b) => (a.status === b.status ? ends(b).localeCompare(ends(a)) : a.status === "active" ? -1 : 1))) {
    const key = strainKey(c.genetic);
    const g = groups.get(key) ?? { key, name: key ? c.genetic : "Unnamed runs", runs: [] };
    const finished = g.runs.filter((x) => x.status !== "active").length;
    if (c.status === "active" || finished < FINISHED_PER_STRAIN || chosen.some((x) => x.id === c.id)) g.runs.push(c);
    groups.set(key, g);
  }
  const strains = [...groups.values()].sort((a, b) => Number(b.runs.some((c) => c.status === "active")) - Number(a.runs.some((c) => c.status === "active")) || a.name.localeCompare(b.name));

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
      <Head base={base} />
      <p className="mt-3 max-w-2xl text-[15px] text-muted">
        Pick up to four runs. Each is drawn from its own flip, so day 30 of one sits over day 30 of the other.
        {first && picked.length > 1 ? ` The ceiling and target bands are ${first.name}'s, as its profile reads today.` : ""}
      </p>

      <form method="get" className="card mt-6 px-5 py-4">
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {strains.map((g) => (
            <fieldset key={g.key} className="min-w-0">
              <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{g.name}</legend>
              <div className="mt-1.5 space-y-1">
                {g.runs.map((c) => (
                  <label key={c.id} className="flex min-h-[32px] items-center gap-2.5 text-sm text-bone">
                    <input type="checkbox" name="run" value={c.id} defaultChecked={chosen.some((x) => x.id === c.id)} className="h-6 w-6 shrink-0 accent-ember" />
                    <span className="min-w-0">
                      {roomOf(c).name}
                      <span className="text-muted">
                        , {when(c)}
                        {withEntries.has(c.id) ? "" : ", no entries"}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <p className="text-xs text-muted">{dropped > 0 ? `${dropped} more ${dropped === 1 ? "was" : "were"} picked. The first four are drawn.` : "Runs with no entries have nothing to draw."}</p>
          <button type="submit" className="btn-small">
            Compare
          </button>
        </div>
      </form>

      {[
        { title: "Runoff EC", series: ecAll, unit: "mS/cm", label: "Runoff EC by flower day, runs overlaid" },
        { title: "Runoff %", series: pctAll, unit: "%", label: "Runoff percentage by flower day, runs overlaid" },
        { title: "Feed EC", series: feedAll, unit: "mS/cm", label: "Feed EC by flower day, runs overlaid" },
      ].map((c) => (
        <section key={c.title} className="card mt-4 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-xl text-bone">{c.title}</h2>
            <Legend series={c.series} />
          </div>
          <div className="mt-4">
            <LineChart series={c.series} height={220} yLabel={c.unit} ariaLabel={c.label} />
          </div>
        </section>
      ))}
    </Shell>
  );
}

function Head({ base }: { base: string }) {
  return (
    <>
      <Link href={`${base}/rooms`} className="inline-flex min-h-[24px] items-center text-sm text-muted hover:text-flare">
        All rooms
      </Link>
      <p className="eyebrow mt-4">Compare</p>
      <h1 className="mt-2 text-3xl sm:text-4xl">Run against run</h1>
    </>
  );
}
