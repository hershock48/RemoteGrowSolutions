import Gauge from "./Gauge";
import RoomVisual from "./RoomVisual";
import StatusMark from "./StatusMark";
import { SAMPLE_DAY, SAMPLE_NOW, SAMPLE_ROOM } from "@/lib/sample";

/**
 * A flower room as the app shows it, on the public home page, so a visitor
 * sees the product and not only sentences about it. The parts are the app's
 * own: the room drawn from its profile (RoomVisual, as on a facility's Home),
 * the day of the run, rings for four readings against the room's setpoints
 * (Gauge, as at the top of a room page) and the flag the rules raise, in the
 * rules' words. The room is made up (lib/sample.ts) and says so.
 *
 * Server-rendered SVG: no image file and no script.
 */
export default function SampleRoom({ className = "" }: { className?: string }) {
  const room = SAMPLE_ROOM;
  const t = room.targets;
  const ceiling = t.runoffEcMax ?? 0;
  return (
    <figure className={`card m-0 p-4 sm:p-5 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="font-display text-xl font-bold text-bone">{room.name}</p>
        <span className="pill">Sample</span>
      </div>
      <div className="mt-1 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-bone">
          Day {SAMPLE_DAY} <span className="font-normal text-muted">of {room.flowerDays}</span>
        </span>
        <span className="text-muted">{room.genetics}</span>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-ink" aria-hidden="true">
        <div className="h-full rounded-full bg-warn" style={{ width: `${(SAMPLE_DAY / room.flowerDays) * 100}%` }} />
      </div>
      <div className="mt-3">
        <RoomVisual room={room} tone="warn" compact progress={SAMPLE_DAY / room.flowerDays} />
      </div>
      {/* The rings are the room page's, a little smaller, so four fit across a
          phone from 390 up. Narrower, "Runoff EC" wraps and drops its ring
          out of line, so they go two by two. 72px, not 64: at 64 the units
          inside the ring drew at about 6px, and 72 still fits four at 390. */}
      <div className="mt-3 grid grid-cols-2 gap-y-3 min-[390px]:grid-cols-4 [&_svg]:h-[72px] [&_svg]:w-[72px]">
        <Gauge label="Temp" unit="°F" value={SAMPLE_NOW.tempF} range={t.tempF} />
        <Gauge label="RH" unit="%" value={SAMPLE_NOW.rh} range={t.rh} />
        <Gauge label="Runoff EC" unit="mS/cm" value={SAMPLE_NOW.runoffEc} ceiling={t.runoffEcMax} digits={1} />
        <Gauge label="Runoff" unit="%" value={SAMPLE_NOW.runoffPct} range={t.runoffPct} digits={1} />
      </div>
      <p className="mt-4 flex items-start gap-2 text-[13px] text-bone/90">
        <StatusMark tone="warn" label="Outside its setpoint:" className="mt-[3px]" />
        Runoff EC {SAMPLE_NOW.runoffEc.toFixed(1)} above the room&apos;s {ceiling.toFixed(1)} ceiling.
      </p>
      <figcaption className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-muted">
        The app shows every flower room like this, to your team and to your consultant. This one is a sample.
      </figcaption>
    </figure>
  );
}
