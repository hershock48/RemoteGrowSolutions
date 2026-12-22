import { ml, pct } from "@/lib/irrigation";
import { buildSchedule, fmtClock, parseHHMM } from "@/lib/schedule";
import type { Room } from "@/lib/types";

/**
 * The irrigation schedule, read out: the drippers it is calculated from, P1
 * and P2 as a strip across the lights-on window, every shot with the time it
 * turns on and off and what it delivers per plant, and the day's totals.
 */
export default function ScheduleView({ room, editHref, advisory }: { room: Room; editHref?: string; advisory?: boolean }) {
  const b = buildSchedule(room.schedule, room.emittersPerPlant, room.emitterGph, room.containerGal);
  const perMin = room.emittersPerPlant * room.emitterGph * 63.09;

  if (!room.schedule || b.feeds === 0) {
    return (
      <div className="rounded-lg border border-dashed border-edge/70 px-4 py-4 text-sm text-muted">
        <p>
          {room.emittersPerPlant} dripper{room.emittersPerPlant === 1 ? "" : "s"} per plant at {room.emitterGph} GPH each delivers {ml(perMin)} mL a minute per plant.
        </p>
        {!editHref ? (
          // Somebody who does not change the room's profile (the crew, lib/people.ts) is told, not sent to its form.
          <p className="mt-1">{advisory ? "No schedule is on this room." : "No P1 and P2 schedule is on this room yet."} A lead or your consultant adds it on the room profile.</p>
        ) : advisory ? (
          // A veg, mother or clone room may be hand watered: say what a schedule would add, not that one is missing.
          <p className="mt-1">
            No schedule is on this room. If it runs on a timer,{" "}
            <a href={editHref} className="hit font-semibold text-flare hover:underline">
              add lights on and off and the shot timing
            </a>{" "}
            and every shot is listed here.
          </p>
        ) : (
          <p className="mt-1">
            No P1 and P2 schedule is on this room yet.{" "}
            <a href={editHref} className="font-semibold text-flare hover:underline">
              Add lights on and off, and the P1 and P2 timing
            </a>{" "}
            and every shot is listed here with its on and off time and volume.
          </p>
        )}
      </div>
    );
  }

  const span = b.photoperiodMin ?? 720;
  const on = parseHHMM(room.schedule.lightsOn) ?? 0;
  // The strip in thousandths of its width. The times are HTML at 12px over a
  // stretched drawing, so a phone shows them at the same size as a laptop
  // (the old 640-unit drawing put them at 5px on a phone).
  const Wd = 1000;
  // A shot before lights on draws at the strip's start; the warning under it says when it is.
  const x = (rel: number) => (Math.max(0, Math.min(rel, span)) / span) * Wd;
  const hours = Array.from({ length: Math.floor(span / 120) + 1 }, (_, i) => i * 120);
  const shots = (phase: "P1" | "P2", y0: number, y1: number) =>
    b.events
      .filter((e) => e.phase === phase)
      .map((e) => `M${Math.round(x(e.rel))} ${y0}V${y1}`)
      .join("");

  return (
    <div>
      <dl className="grid gap-px overflow-hidden rounded-xl2 border border-line bg-line sm:grid-cols-4">
        <Stat label="Drippers" value={`${room.emittersPerPlant} × ${room.emitterGph} GPH`} sub={`${ml(perMin)} mL a minute per plant`} />
        <Stat label="Feeds a day" value={String(b.feeds)} sub={`${b.p1?.shots ?? 0} in P1, ${b.p2?.shots ?? 0} in P2`} />
        <Stat label="Total volume" value={`${ml(b.dailyMl)} mL`} sub="per plant, per day" />
        <Stat label="Of the container" value={b.substratePct === null ? "No container size" : pct(b.substratePct)} sub={room.containerGal ? `${room.containerGal} gal` : "add it on the profile"} />
      </dl>

      <div className="chart lc mt-4" role="img" aria-label={`Irrigation across the lights-on window: ${b.feeds} shots from ${b.events[0].on} to ${b.events[b.events.length - 1].off}`}>
        <div className="flex justify-between gap-3" aria-hidden="true">
          <span className="lc-t" data-lc-text>Lights on {room.schedule.lightsOn}</span>
          <span className="lc-t" data-lc-text>Lights off {room.schedule.lightsOff}</span>
        </div>
        <div className="relative mt-1.5 h-[30px] rounded" style={{ background: "var(--chart-shade)" }}>
          <svg viewBox={`0 0 ${Wd} 30`} preserveAspectRatio="none" className="lc-strip absolute inset-0 h-full w-full overflow-visible" aria-hidden="true" focusable="false">
            <path className="lc-grid" d={hours.map((h) => `M${Math.round(x(h))} 0V34`).join("")} />
            <path className="lc-shot lc-secondary" d={shots("P1", 3, 27)} />
            <path className="lc-shot lc-fourth" d={shots("P2", 9, 21)} />
          </svg>
        </div>
        <div className="lc-x" aria-hidden="true">
          {hours.map((h, i) => (
            <span key={h} data-lc-text className={`lc-t${h === 0 ? " lc-first" : h >= span - 60 ? " lc-last" : ""}${hours.length > 4 && i % 2 === 1 ? " lc-minor" : ""}`} style={{ left: `${Math.round(x(h)) / 10}%` }}>
              {fmtClock(on + h)}
            </span>
          ))}
        </div>
      </div>

      {b.warnings.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-warn">
          {b.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {(["P1", "P2"] as const).map((name) => {
          const t = name === "P1" ? b.p1 : b.p2;
          const events = b.events.filter((e) => e.phase === name);
          return (
            <div key={name} className="rounded-lg border border-line">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-2.5">
                <h3 className="font-display text-base font-bold tracking-normal text-bone">
                  <span className={`dot mr-2 align-middle ${name === "P1" ? "bg-flare" : "bg-ember-hot"}`} aria-hidden="true" />
                  {name}
                  <span className="ml-2 text-xs font-normal text-muted">{name === "P1" ? "ramp to field capacity" : "maintenance"}</span>
                </h3>
                <span className="text-xs text-muted">{t ? `${t.shots} × ${ml(t.shotMl)} mL = ${ml(t.totalMl)} mL` : "Not set"}</span>
              </div>
              {t ? (
                <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={`${name} shots, scrolls sideways on a small phone`}>
                <table className="tbl [&_td]:px-2 [&_th]:px-2 sm:[&_td]:px-3 sm:[&_th]:px-3">
                  <thead>
                    <tr>
                      <th scope="col">Shot</th>
                      <th scope="col">On</th>
                      <th scope="col">Off</th>
                      <th scope="col">mL</th>
                      <th scope="col">Day so far</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e) => (
                      <tr key={e.n}>
                        <td className="text-muted">{e.n}</td>
                        <td className="font-semibold">{e.on}</td>
                        <td>{e.off}</td>
                        <td>{ml(e.ml)}</td>
                        <td className="text-muted">{ml(e.cumMl)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              ) : (
                <p className="px-4 py-3 text-sm text-muted">No {name} timing on the profile.</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted">Volumes are nominal: dripper size times run time, per plant. Verify dripper output with a cup and a timer.</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-ink-panel px-4 py-3">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="mt-0.5 font-display text-lg font-bold text-bone">{value}</dd>
      <dd className="text-xs text-muted">{sub}</dd>
    </div>
  );
}
