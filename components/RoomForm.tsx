import { cloneElement, type ReactElement } from "react";
import { saveRoom } from "@/app/f/actions";
import KeepTyped from "@/components/KeepTyped";
import Notice from "@/components/Notice";
import OnceToken from "@/components/OnceToken";
import RoomFormChecks from "@/components/RoomFormChecks";
import SubmitButton from "@/components/SubmitButton";
import { boxesFor, describePart, formValues, message, partById } from "@/lib/roomform";
import { LIVE_PLATFORMS, SUBSTRATES, TARGET_FIELDS, type TargetDef } from "@/lib/site";
import type { Room } from "@/lib/types";

/**
 * The room profile: equipment that rarely changes on the left, targets that
 * change through a cycle on the right. Both are one record; the split is
 * visual, because the grower fills the first once and the consultant edits
 * the second on the weekly call.
 *
 * The lighting and irrigation schedule is its own block. Shot size is never
 * typed: it comes from the drippers per plant and the dripper size, so the
 * room page can list every P1 and P2 shot with its on and off time, its
 * volume, and the day's total.
 *
 * A refusal comes back to this form with the sentence beside the box it is
 * about, and what was typed put back (KeepTyped). The refusals a person can
 * see coming are stopped in the browser first (RoomFormChecks). An edit
 * carries the version it was drawn from, so a form opened before somebody
 * else's save cannot put their changes back: it comes back as `stale`, drawn
 * from their save, with only the boxes this person typed in put back over it
 * (KeepTyped typedOnly). A box they changed and this person left alone shows
 * theirs, even when this person typed in the other box of the same pair.
 */

export type Stale = {
  /** Parts only the other save changed: the form shows theirs. */
  taken: string[];
  /** Parts both changed: the form keeps the boxes this person typed in, and shows theirs in the rest. */
  both: string[];
  /** "the consultant", "the grower", or "" when it was the same side (another tab, another phone). */
  by: string;
  /** When that save was made, on the facility clock. */
  when?: string;
};

export default function RoomForm({ slug, room, err, stale }: { slug: string; room?: Room; err?: string; stale?: Stale }) {
  const v = formValues(room);
  const platforms: string[] = [...LIVE_PLATFORMS, "None yet"];
  if (room?.sensorPlatform && !platforms.includes(room.sensorPlatform)) platforms.unshift(room.sensorPlatform);
  const said = message(err);
  const errBoxes = boxesFor(err);
  // What the other save did to a part, said once under it: under its box,
  // its pair, the light times or the phase.
  const note = (id: string) => {
    if (!stale) return undefined;
    const at = stale.when ? ` at ${stale.when}` : "";
    if (stale.taken.includes(id)) return stale.by ? `Changed by ${stale.by}${at}.` : `Changed in another tab or on another device${at}.`;
    if (stale.both.includes(id)) return `${stale.by ? `${cap(stale.by)} saved ${describePart(id, v)} here` : `Saved as ${describePart(id, v)} in another tab or on another device`}${at}. What you typed is kept.`;
    return undefined;
  };
  // What every box takes from the facts above: its error, and its part's
  // note when the box is the whole part.
  const box = (name: string) => ({ name, err: errBoxes.includes(name) ? said : undefined, note: partById(name) ? note(name) : undefined });
  const described = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(" ") || undefined;
  const lightsNote = note("lights");
  const version = room ? room.updatedAt ?? room.createdAt : 0;

  return (
    // Keyed by the version drawn: after a refusal for a newer save the form is
    // drawn again from that save, and KeepTyped puts the typing back over it.
    <form key={room ? `${room.id}:${version}` : "new"} action={saveRoom} className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
      <input type="hidden" name="slug" value={slug} />
      {room && <input type="hidden" name="id" value={room.id} />}
      {room && <input type="hidden" name="seen" value={version} />}
      {room && <input type="hidden" name="drawn" value={JSON.stringify(v)} />}
      {!room && <OnceToken />}
      {/* Only the boxes typed in are kept: put back into the form drawn from
          somebody else's save, a copy of every box would bring back the
          values they changed. */}
      <KeepTyped id={`${slug}:room:${room?.id ?? "new"}`} typedOnly />
      <RoomFormChecks />
      {stale && <StaleNotice stale={stale} values={v} />}

      <fieldset className="card p-6">
        <legend className="eyebrow px-1">The room</legend>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Room name" {...box("name")}>
            <input className="field" defaultValue={v.name} required maxLength={60} placeholder="Flower 01" />
          </Field>
          <Field label="Kind" {...box("kind")}>
            <select className="field" defaultValue={v.kind}>
              <option value="flower">Flower</option>
              <option value="veg">Veg</option>
              <option value="mom">Mother</option>
              <option value="clone">Clone</option>
            </select>
          </Field>
          <Field label="Fixture model" {...box("fixtureModel")}>
            <input className="field" defaultValue={v.fixtureModel} maxLength={80} placeholder="Ion 720W" />
          </Field>
          <Field label="Fixtures" {...box("fixtureCount")}>
            <input className="field" type="number" inputMode="numeric" min={0} defaultValue={v.fixtureCount} />
          </Field>
          <Field label="Canopy, sq ft" {...box("canopySqft")}>
            <input className="field" type="number" inputMode="decimal" min={0} step="1" defaultValue={v.canopySqft} />
          </Field>
          <Field label="Plants per light" {...box("plantsPerLight")}>
            <input className="field" type="number" inputMode="decimal" min={0} step="0.5" defaultValue={v.plantsPerLight} />
          </Field>
          <Field label="Substrate" {...box("substrate")}>
            <select className="field" defaultValue={v.substrate}>
              {SUBSTRATES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Container volume, gallons" {...box("containerGal")}>
            <input className="field" type="number" inputMode="decimal" min={0} step="0.1" defaultValue={v.containerGal} />
          </Field>
          <Field label="Benches or rows" hint="For the drawing of the room." {...box("benches")}>
            <input className="field" type="number" inputMode="numeric" min={1} max={24} step="1" defaultValue={v.benches} />
          </Field>
          <Field label="Feed zones" hint="Each zone gets its own runoff reads." {...box("feedZones")}>
            <input className="field" type="number" inputMode="numeric" min={1} max={24} step="1" defaultValue={v.feedZones} />
          </Field>
          <Field label="Drippers per plant" hint="With the dripper size, this sets the shot size and the daily volume." {...box("emittersPerPlant")}>
            <input className="field" type="number" inputMode="decimal" min={0} step="1" defaultValue={v.emittersPerPlant} />
          </Field>
          <Field label="Dripper size, GPH" hint="Nominal. Verify with a cup and a timer." {...box("emitterGph")}>
            <input className="field" type="number" inputMode="decimal" min={0} step="0.01" defaultValue={v.emitterGph} />
          </Field>
          <Field label="Veg duration, days" {...box("vegDays")}>
            <input className="field" type="number" inputMode="numeric" min={0} defaultValue={v.vegDays} />
          </Field>
          <Field label="Flower duration, days" {...box("flowerDays")}>
            <input className="field" type="number" inputMode="numeric" min={1} defaultValue={v.flowerDays} />
          </Field>
          <Field label="Sensor platform" {...box("sensorPlatform")}>
            <select className="field" defaultValue={v.sensorPlatform}>
              <option value="">Choose one</option>
              {platforms.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="Irrigation controller" {...box("controller")}>
            <input className="field" defaultValue={v.controller} maxLength={120} />
          </Field>
          <Field label="HVAC" {...box("hvac")}>
            <input className="field" defaultValue={v.hvac} maxLength={160} />
          </Field>
          <Field label="Dehumidification" {...box("dehu")}>
            <input className="field" defaultValue={v.dehu} maxLength={160} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Genetics usually run here" {...box("genetics")}>
              <input className="field" defaultValue={v.genetics} maxLength={200} />
            </Field>
          </div>
        </div>
      </fieldset>

      <div className="space-y-6">
        <fieldset id="schedule" className="card scroll-mt-28 p-6">
          <legend className="eyebrow px-1">Lights and irrigation schedule</legend>
          <p className="mt-2 text-sm text-muted">P1 is the ramp from lights on to field capacity, P2 the maintenance shots after it. Times are on the facility clock.</p>
          {/* A time box needs about 125px to show "06:30 AM" whole, and the AM
              was cut off at 390. On a phone a time box and a phase's frame give
              up a little padding, and the boxes go two to a row only where a
              time fits: from 360px for the light times, from 375px inside a
              phase's frame. */}
          <Group id="lights" err={errBoxes.includes("lightsOn") ? said : undefined} note={lightsNote}>
            <div className="mt-4 grid gap-3 min-[360px]:grid-cols-2">
              {(["lightsOn", "lightsOff"] as const).map((k) => (
                <Field key={k} label={k === "lightsOn" ? "Lights on" : "Lights off"} {...box(k)} err={undefined}>
                  <input
                    className="field max-sm:!px-2.5"
                    type="time"
                    defaultValue={v[k]}
                    data-sched="lights"
                    data-msg="A schedule needs a lights on and a lights off time."
                    data-same={k === "lightsOff" ? "Lights off cannot be the same time as lights on." : undefined}
                    aria-invalid={errBoxes.includes(k) || undefined}
                    aria-describedby={described(errBoxes.includes(k) && "g-lights-err", lightsNote && "g-lights-note")}
                  />
                </Field>
              ))}
            </div>
          </Group>
          {(["p1", "p2"] as const).map((p) => {
            const N = p.toUpperCase();
            const msg = `${N} needs a first shot time, a number of shots and a shot length, or none of them.`;
            const bad = errBoxes.includes(`${p}Start`);
            const phaseNote = note(p);
            const extra = (needed: boolean) => ({ "data-sched": p, "data-need": needed ? "" : undefined, "data-msg": needed ? msg : undefined, "aria-invalid": bad || undefined, "aria-describedby": described(bad && `g-phase-${p}-err`, phaseNote && `g-phase-${p}-note`) });
            // Shots and shot length take the server's own bounds (lib/roomform
            // readSchedule: 1 to 60 shots, 0.01 minutes or more), so a 0 stops here.
            return (
              <Group key={p} id={`phase-${p}`} err={bad ? said : undefined} note={phaseNote} className="mt-4 rounded-lg border border-line px-2.5 py-3 sm:p-3" label={N}>
                <div className="mt-2 grid gap-3 min-[375px]:grid-cols-2">
                  <Field label="First shot at" {...box(`${p}Start`)} err={undefined}>
                    <input className="field max-sm:!px-2.5" type="time" defaultValue={v[`${p}Start`]} {...extra(true)} />
                  </Field>
                  <Field label="Shots" {...box(`${p}Shots`)} err={undefined}>
                    <input className="field" type="number" inputMode="numeric" min={1} max={60} step="1" defaultValue={v[`${p}Shots`]} {...extra(true)} />
                  </Field>
                  <Field label="Shot length, min" {...box(`${p}ShotMin`)} err={undefined}>
                    <input className="field" type="number" inputMode="decimal" min="0.01" max={120} step="0.01" defaultValue={v[`${p}ShotMin`]} {...extra(true)} />
                  </Field>
                  <Field label="Minutes apart" {...box(`${p}Every`)} err={undefined}>
                    <input className="field" type="number" inputMode="decimal" min={0} max={720} step="1" defaultValue={v[`${p}Every`]} {...extra(false)} />
                  </Field>
                </div>
              </Group>
            );
          })}
        </fieldset>

        <fieldset id="targets" className="card scroll-mt-28 p-6">
          <legend className="eyebrow px-1">Targets</legend>
          <p className="mt-2 text-sm text-muted">
            The room&apos;s own setpoints. Every reading is compared to these and nothing else. Change them on the
            weekly call as the crop moves.
          </p>
          <div className="mt-4 space-y-4">
            {TARGET_FIELDS.map((d) =>
              d.boxes.length === 2 ? (
                <Pair key={d.key} d={d} v={v} err={errBoxes.includes(d.boxes[0]) ? said : undefined} note={note(d.key)} />
              ) : (
                <div key={d.key} id={`t-${d.key}`} className="scroll-mt-28">
                  <Field label={d.label} {...box(d.boxes[0])}>
                    <input className="field" type="number" inputMode="decimal" min={d.min} max={d.max} step={d.step} defaultValue={v[d.boxes[0]]} />
                  </Field>
                </div>
              )
            )}
          </div>
        </fieldset>

        {room && (
          <div>
            <label className="flex items-center gap-3 text-sm text-muted">
              <input type="checkbox" name="archived" value="yes" defaultChecked={v.archived === "yes"} className="h-6 w-6 shrink-0 accent-ember" aria-describedby={note("archived") ? "archived-note" : undefined} />
              Archive this room (keeps its history, removes it from the dashboard)
            </label>
            {note("archived") && (
              <span id="archived-note" className="hint text-bone">
                {note("archived")}
              </span>
            )}
          </div>
        )}

        <SubmitButton className="btn-primary w-full" pendingText={room ? "Saving…" : "Adding…"}>
          {room ? "Save room" : "Add room"}
        </SubmitButton>
      </div>
    </form>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Nothing was saved because somebody else saved first: what they changed, and what to do. */
function StaleNotice({ stale, values }: { stale: Stale; values: Record<string, string> }) {
  const list = (ids: string[]) => (
    <ul className="mt-1 list-disc space-y-0.5 pl-5">
      {ids.map((id) => (
        <li key={id}>
          {partById(id)?.label}: {describePart(id, values)}
        </li>
      ))}
    </ul>
  );
  // The other save was this person's own (another tab, another phone) when
  // `by` is empty, so it is never "they" or "you both".
  const who = stale.by ? `${cap(stale.by)} saved this room` : "This room was saved in another tab or on another device";
  return (
    <div className="col-span-full">
      <Notice tone="error">
        <p>
          Nothing was saved. {who}
          {stale.when ? ` at ${stale.when}` : ""}, after you opened this form.
        </p>
        {stale.taken.length > 0 && (
          <div className="mt-2">
            <p>{stale.by ? "What they changed is in the form now:" : "What that save changed is in the form now:"}</p>
            {list(stale.taken)}
          </div>
        )}
        {stale.both.length > 0 && (
          <div className="mt-2">
            <p>{stale.by ? "You both changed these. The form keeps what you typed. They saved:" : "This form and that save both changed these. The form keeps what you typed. That save has:"}</p>
            {list(stale.both)}
          </div>
        )}
        <p className="mt-2">{stale.taken.length || stale.both.length ? "Check the form and save again." : "The form shows the room as it is now, with what you typed put back. Check it and save again."}</p>
      </Notice>
    </div>
  );
}

type BoxProps = { name: string; label: string; hint?: string; err?: string; note?: string };

/**
 * A labelled box. The hint, a note about another save and an error are tied
 * to the box with aria-describedby, so a screen reader hears them with it.
 */
function Field({ name, label, hint, err, note, children }: BoxProps & { children: ReactElement<Record<string, unknown>> }) {
  const ids = [err && `${name}-err`, note && `${name}-note`, hint && `${name}-hint`].filter(Boolean).join(" ");
  const own = children.props;
  return (
    <div id={`f-${name}`} className="scroll-mt-28">
      <label className="label" htmlFor={name}>
        {label}
      </label>
      {cloneElement(children, {
        id: name,
        name,
        "aria-describedby": [own["aria-describedby"], ids].filter(Boolean).join(" ") || undefined,
        "aria-invalid": err ? true : own["aria-invalid"],
        className: `${own.className ?? ""} aria-[invalid=true]:border-alert`,
      })}
      {hint && (
        <span id={`${name}-hint`} className="hint">
          {hint}
        </span>
      )}
      {note && (
        <span id={`${name}-note`} className="hint text-bone">
          {note}
        </span>
      )}
      {err && (
        <div id={`${name}-err`} className="mt-2">
          <Notice tone="error">{err}</Notice>
        </div>
      )}
    </div>
  );
}

/** Boxes that are refused together (the light times, a phase), with the one sentence and the one note under them. */
function Group({ id, err, note, label, className = "", children }: { id: string; err?: string; note?: string; label?: string; className?: string; children: React.ReactNode }) {
  return (
    <div id={id} role={label ? "group" : undefined} aria-labelledby={label ? `g-${id}-label` : undefined} className={`scroll-mt-28 ${className}`}>
      {label && (
        <p id={`g-${id}-label`} className="font-display text-base font-bold text-bone">
          {label}
        </p>
      )}
      {children}
      {note && (
        <span id={`g-${id}-note`} className="hint text-bone">
          {note}
        </span>
      )}
      {err && (
        <div id={`g-${id}-err`} className="mt-3">
          <Notice tone="error">{err}</Notice>
        </div>
      )}
    </div>
  );
}

/** A setpoint as a low and a high. Its bounds and step are the reading's own (TARGET_FIELDS). */
function Pair({ d, v, err, note }: { d: TargetDef; v: Record<string, string>; err?: string; note?: string }) {
  const id = `t-${d.key}`;
  const described = [err && `${id}-err`, note && `${id}-note`].filter(Boolean).join(" ") || undefined;
  const msg = d.required ? `Give ${d.name} both a low and a high.` : `Give ${d.name} both a low and a high, or clear both.`;
  return (
    <div id={id} role="group" aria-labelledby={`${id}-label`} className="scroll-mt-28">
      <span id={`${id}-label`} className="label">
        {d.label}
      </span>
      <div className="grid grid-cols-2 gap-2">
        {d.boxes.map((name, i) => (
          <input
            key={name}
            id={name}
            name={name}
            aria-label={`${d.label}, ${i ? "high" : "low"}`}
            aria-describedby={described}
            aria-invalid={err ? true : undefined}
            className="field aria-[invalid=true]:border-alert"
            type="number"
            inputMode="decimal"
            min={d.min}
            max={d.max}
            step={d.step}
            required={d.required}
            defaultValue={v[name]}
            placeholder={i ? "high" : "low"}
            data-pair={d.key}
            data-required={d.required ? "" : undefined}
            data-msg={msg}
          />
        ))}
      </div>
      {note && (
        <span id={`${id}-note`} className="hint text-bone">
          {note}
        </span>
      )}
      {err && (
        <div id={`${id}-err`} className="mt-2">
          <Notice tone="error">{err}</Notice>
        </div>
      )}
    </div>
  );
}
