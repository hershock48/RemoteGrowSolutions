import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { runReadings } from "@/lib/series";
import { csvName, runCsv } from "@/lib/runcsv";

/**
 * A run's entries as a CSV file (lib/runcsv.ts). The same door as the run's
 * page: signed in to this facility, or the consultant. The room and the run
 * must both be the facility's, or a run id from another facility would read
 * out its entries. The entries are the page's own: by the run's id, then by
 * date for entries saved before entries carried one (runReadings).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string; run: string }> }) {
  const { slug, id, run } = await params;
  const { facility, today } = await requireFacility(slug);
  const [room, cycle] = await Promise.all([store.room(id), store.cycle(run)]);
  if (!room || room.facilityId !== facility.id || !cycle || cycle.facilityId !== facility.id || cycle.roomId !== room.id) {
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const end = cycle.status === "active" ? today : (cycle.harvestedOn ?? today);
  const rows = runReadings(await store.checkinsForRun(room.id, cycle.id, cycle.flipDate, end), cycle);
  return new Response(runCsv({ room, cycle, rows, timezone: facility.timezone }), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${csvName(room, cycle)}"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
    },
  });
}
