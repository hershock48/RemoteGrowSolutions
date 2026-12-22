import type { Metadata } from "next";
import { cache, cloneElement, type ReactElement, type ReactNode } from "react";
import Shell from "@/components/Shell";
import ConfirmButton from "@/components/ConfirmButton";
import KeepTyped from "@/components/KeepTyped";
import Notice from "@/components/Notice";
import PasscodeReset from "@/components/PasscodeReset";
import PeopleCard from "@/components/PeopleCard";
import StatusMark from "@/components/StatusMark";
import SubmitButton from "@/components/SubmitButton";
import TimezoneSelect from "@/components/TimezoneSelect";
import { checkSensorKey, saveProfile, saveSensors, saveTasks } from "@/app/f/actions";
import { PASSCODE_MIN } from "@/lib/auth";
import { requireSetup } from "@/lib/load";
import { LIVE_LINK_PATTERN, rowName, savedLines } from "@/lib/livelink";
import { secretsReady } from "@/lib/secret";
import { store } from "@/lib/store";
import { VENDOR_KEY_HELP } from "@/lib/vendors";
import { fmtStamp } from "@/lib/dates";
import { quote, usd } from "@/lib/pricing";
import type { SensorConnection, TaskTemplate } from "@/lib/types";
import { ACCESS_OPTIONS, EQUIPMENT_CATEGORIES, levelOf, LIVE_PLATFORMS, READINESS, SERVICE_LEVELS } from "@/lib/site";
import { AUTO_LABEL, DEFAULT_TASKS } from "@/lib/tasks";

type Params = { params: Promise<{ slug: string }> };
type Query = { saved?: string; err?: string; perr?: string; https?: string; kept?: string; nokey?: string; row?: string };
type Search = { searchParams: Promise<{ [K in keyof Query]?: string | string[] }> };

// One gate per request, shared by the title and the page. The title names the
// facility, so it goes through the same door as the page. The profile is
// setup, so the crew is sent to the facility's home (lib/people.ts).
const access = cache(requireSetup);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { facility } = await access((await params).slug);
  return { title: `Profile · ${facility.name}` };
}

/** The profile form's refusals, by code, so the address never puts its own words on the page. */
const PROFILE_ERRORS: Record<string, { text: string; field?: string }> = {
  name: { text: "The facility needs a name.", field: "name" },
  number: { text: "One of the counts is not a number." },
  timezone: { text: "That timezone is not one the system knows. Choose one from the list.", field: "timezone" },
};

/** What ticks a line, short enough for the editor's column. The grower's list reads AUTO_LABEL in full. */
const AUTO_SHORT: Record<keyof typeof AUTO_LABEL, string> = {
  none: "By hand",
  environment: "Temp and RH",
  runoff: "Runoff reads",
  photo: "Video or photo",
  notes: "Observations",
  substrate: "Dryback",
  assigned: "Assigned items",
};

/**
 * The access choices as the select shows them, short enough for a phone. The
 * value stored is still the full sentence, which Home prints and old records
 * hold, so nothing saved before changes.
 */
const ACCESS_SHORT: Record<string, string> = {
  "Viewer invite sent to the consultant": "Viewer invite sent",
  "API key requested from the vendor": "API key requested",
  "Exports uploaded by hand": "Exports by hand",
};

/** Rows of the saved list named in the address ("0,2"), each once, by their place in the list. */
const rowsIn = (list: string | undefined, sensors: SensorConnection[]) =>
  [...new Set((list ?? "").split(","))]
    .filter((s) => /^\d$/.test(s))
    .map(Number)
    .filter((i) => i < sensors.length);

/**
 * The stored task list in a few characters. The editor is keyed on it, so it
 * is drawn again from storage whenever the list changes. Putting the standard
 * list back is a form of its own, and the editor's boxes kept the old lines.
 */
const listKey = (list: readonly TaskTemplate[]) => {
  let h = 0;
  for (const ch of JSON.stringify(list)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

/**
 * Facility onboarding, filled once and edited when something changes. Ten
 * equipment categories as text, because a dropdown of every dehumidifier
 * ever sold is a project of its own and a grower knows what they run.
 *
 * Below it: which sensor platform the facility runs and how RGS sees it, and
 * the task list every flower room is prompted with. The grower fills in the
 * first; the consultant owns the second.
 *
 * Each save confirms beside the form that was sent: the profile at the top,
 * where its redirect lands, the sensor platforms and the task list at the
 * head of their own sections, and the passcode in its card. A refused save
 * puts back what was typed (KeepTyped).
 */
export default async function Profile({ params, searchParams }: Params & Search) {
  const { slug } = await params;
  // A name given twice in a hand-made address arrives as a list, which failed
  // the page (rowsIn splits a string). The first one counts.
  const sp: Query = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const { facility: f, viewer, who } = await access(slug);
  const qte = quote(f.lightsTotal, f.flowerRooms);
  const ready = READINESS[f.readiness];
  const tasks = f.tasks?.length ? f.tasks : DEFAULT_TASKS;
  const saved = f.sensors ?? [];
  const sensorRows: SensorConnection[] = [...saved, { platform: "", account: "", access: "", liveUrl: "", note: "" }].slice(0, 4);
  const keysOn = secretsReady() && store.backend !== "pglite-memory";
  const taskRows = [...tasks, ...Array.from({ length: 2 }, () => ({ id: "", title: "", cadence: "weekdays" as const, auto: "none" as const }))];
  const CADENCE = { weekdays: "Monday to Friday", daily: "Every day", weekly: "Once a week" } as const;
  const refusal = sp.err && Object.hasOwn(PROFILE_ERRORS, sp.err) ? PROFILE_ERRORS[sp.err] : null;
  const invalid = (field: string) => (refusal?.field === field ? "profile-error" : undefined);
  const rows = (list: string | undefined) => (sp.saved === "sensors" ? rowsIn(list, saved) : []);
  const declined = rows(sp.kept);
  const sensorLines = savedLines({
    upgraded: rows(sp.https).map((i) => rowName(saved, i)),
    // A refused address leaves the row with the one it had, if it had one.
    declined: declined.map((i) => ({ name: rowName(saved, i), had: !!saved[i].liveUrl })),
    keyOff: rows(sp.nokey).map((i) => rowName(saved, i)),
  });
  const checked = sp.saved === "keycheck" ? saved[Number(sp.row)]?.key?.check : undefined;
  // Every save stamps the facility. Keyed on the stamp, a confirmation is new
  // after each save and brings itself into view, even when the save landed on
  // the address already showing (the list put back right after saving it).
  const stamp = f.updatedAt ?? 0;

  return (
    <Shell facility={f} viewer={viewer} backend={store.backend} current="/profile">
      <p className="eyebrow">Facility profile</p>
      <h1 className="mt-2 text-3xl sm:text-4xl">{f.name}</h1>
      <p className="mt-2 text-sm text-muted">
        Sign-in name <code className="rounded bg-ink-panel px-1.5 py-0.5 text-bone">{f.slug}</code>.{" "}
        {/* Counts left blank are stored as 0, which priced the facility at the lowest tier. */}
        {f.flowerRooms > 0 && f.lightsTotal > 0 ? (
          <>
            Tier by current counts: {qte.tier.name}, {usd(qte.tier.monthly)}
            {qte.tier.open ? "+" : ""} a month.
          </>
        ) : (
          "The tier is worked out once the flower rooms and lights are filled in."
        )}
      </p>

      {sp.saved === "created" && <Notice className="mt-6">Facility created. Fill in the profile, then add the rooms.</Notice>}
      {sp.saved === "1" && (
        <Notice key={stamp} className="mt-6">
          Profile saved.
        </Notice>
      )}
      {refusal && (
        <div id="profile-error" className="mt-6">
          <Notice tone="error">{refusal.text}</Notice>
        </div>
      )}

      <form action={saveProfile} className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.2fr]">
        <input type="hidden" name="slug" value={f.slug} />
        <KeepTyped id={`${f.slug}:profile:facility`} done={sp.saved === "1"} />
        <div className="space-y-6">
          <fieldset className="card p-6">
            <legend className="eyebrow px-1">Facility</legend>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <F
                id="name"
                label="Facility name"
                // "sign-in" kept whole: in the two-column layout the line broke after its hyphen.
                hint={
                  <>
                    Renaming the facility keeps its <span className="whitespace-nowrap">sign-in</span> name.
                  </>
                }
                invalid={invalid("name")}
              >
                {/* The pattern stops a name of only spaces here; required lets it through and the server refused it.
                    No title: it was read out with the box on every visit, and "The facility needs a name." sounded like a refusal. */}
                <input id="name" name="name" className="field" defaultValue={f.name} required pattern=".*\S.*" maxLength={120} />
              </F>
              <F id="contact" label="Head grower / primary contact">
                <input id="contact" name="contact" className="field" defaultValue={f.contact} maxLength={120} />
              </F>
              <F id="email" label="Email">
                <input id="email" name="email" type="email" className="field" defaultValue={f.email} maxLength={200} />
              </F>
              <F id="phone" label="Phone">
                <input id="phone" name="phone" type="tel" className="field" defaultValue={f.phone} maxLength={40} />
              </F>
              {/* One row, two thirds to the timezone, so the zone chosen reads whole. */}
              <div className="grid gap-4 sm:col-span-2 sm:grid-cols-[1fr_2fr]">
                <F id="state" label="State">
                  <input id="state" name="state" className="field" defaultValue={f.state} maxLength={60} />
                </F>
                <F id="timezone" label="Timezone" hint="Decides what day an entry belongs to." invalid={invalid("timezone")}>
                  <TimezoneSelect id="timezone" name="timezone" className="field" value={f.timezone} />
                </F>
              </div>
              <F id="flowerRooms" label="Flower rooms">
                <input id="flowerRooms" name="flowerRooms" type="number" inputMode="numeric" min={0} className="field" defaultValue={f.flowerRooms} />
              </F>
              <F id="lightsTotal" label="Flowering lights, total">
                <input id="lightsTotal" name="lightsTotal" type="number" inputMode="numeric" min={0} className="field" defaultValue={f.lightsTotal} />
              </F>
              <F id="canopySqft" label="Flowering canopy, sq ft">
                {/* step="any": the server keeps decimals, and the browser refused 1200.5 at the default step of 1. */}
                <input id="canopySqft" name="canopySqft" type="number" inputMode="decimal" min={0} step="any" className="field" defaultValue={f.canopySqft || ""} />
              </F>
              <F id="vegRooms" label="Veg rooms">
                <input id="vegRooms" name="vegRooms" type="number" inputMode="numeric" min={0} className="field" defaultValue={f.vegRooms} />
              </F>
              <F id="momRooms" label="Mother rooms">
                <input id="momRooms" name="momRooms" type="number" inputMode="numeric" min={0} className="field" defaultValue={f.momRooms} />
              </F>
            </div>
          </fieldset>

          <fieldset className="card p-6">
            <legend className="eyebrow px-1">Level of service</legend>
            {viewer === "rgs" ? (
              <div className="mt-4">
                <F
                  id="level"
                  label="Level"
                  // The level's own words were cut off in the closed box at every width, so they are here, as the grower reads them.
                  hint={
                    levelOf(f.level)
                      ? `The grower reads "${levelOf(f.level)!.reviews} ${levelOf(f.level)!.calls}" on the home page and here. Data is entered daily at every level.`
                      : "The grower sees this on the home page and here. Data is entered daily at every level."
                  }
                >
                  <select id="level" name="level" className="field" defaultValue={f.level ?? ""}>
                    <option value="">Not set</option>
                    {SERVICE_LEVELS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </F>
              </div>
            ) : (
              <div className="mt-3">
                <p className="font-semibold text-bone">{levelOf(f.level)?.name ?? "Not set yet"}</p>
                <p className="mt-1 text-sm text-muted">
                  {levelOf(f.level) ? `${levelOf(f.level)!.reviews} ${levelOf(f.level)!.calls} ` : ""}Your team enters every room&apos;s readings daily.
                </p>
              </div>
            )}
          </fieldset>

          <fieldset className="card p-6">
            <legend className="eyebrow px-1">Performance status</legend>
            {viewer === "rgs" ? (
              <div className="mt-4 space-y-4">
                <F id="readiness" label="Status">
                  <select id="readiness" name="readiness" className="field" defaultValue={f.readiness}>
                    {(Object.keys(READINESS) as (keyof typeof READINESS)[]).map((k) => (
                      <option key={k} value={k}>
                        {READINESS[k].name}
                      </option>
                    ))}
                  </select>
                </F>
                <F id="readinessNote" label="Why, in a sentence the grower will read">
                  <textarea id="readinessNote" name="readinessNote" className="field" defaultValue={f.readinessNote} maxLength={1000} />
                </F>
              </div>
            ) : (
              <div className="mt-3">
                <p className="font-semibold text-bone">{ready.name}</p>
                <p className="mt-1 text-sm text-muted">{f.readinessNote || ready.body}</p>
              </div>
            )}
          </fieldset>

          {/* The same form's Save, beside the consultant's level and status and
              above the ten equipment boxes on a phone, so neither side scrolls
              past the equipment to save what it just changed. */}
          <SubmitButton className="btn-primary w-full">Save profile</SubmitButton>
        </div>

        <fieldset className="card p-6">
          <legend className="eyebrow px-1">Equipment and practices</legend>
          <p className="mt-2 text-sm text-muted">Facility-wide. Room-specific fixtures, emitters and targets live on each room.</p>
          <div className="mt-4 space-y-4">
            {EQUIPMENT_CATEGORIES.map((c) => (
              <div key={c.id}>
                <label className="label" htmlFor={`eq_${c.id}`}>
                  {c.name}
                </label>
                <textarea id={`eq_${c.id}`} name={`eq_${c.id}`} className="field min-h-[72px]" defaultValue={f.equipment[c.id] ?? ""} placeholder={c.hint} maxLength={2000} />
              </div>
            ))}
          </div>
          <SubmitButton className="btn-primary mt-6 w-full">Save profile</SubmitButton>
        </fieldset>
      </form>

      {/* The consultant's own note from setting the facility up (the new-facility form). Never the grower's to read. */}
      {viewer === "rgs" && f.intakeNote && (
        <section className="card mt-8 p-6" aria-labelledby="intake-note">
          <h2 id="intake-note" className="eyebrow font-sans">
            Your notes from setting it up
          </h2>
          <p className="mt-3 max-w-3xl whitespace-pre-line text-sm text-bone/85">{f.intakeNote}</p>
          <p className="hint">Only you see this.</p>
        </section>
      )}

      {/* ── Sensor platforms ── */}
      <section id="sensors" className="card mt-8 scroll-mt-28 p-6">
        <p className="eyebrow">Sensor platforms</p>
        <h2 className="mt-2 text-xl text-bone">Aroya, Growlink, TrolMaster</h2>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Record the platform this facility runs and how the consultant gets to see it. Paste the address of the live graphs and both sides can open them from every room. Enter the API key the vendor issued and the readings can be pulled in. A username and password are never asked for: no vendor lets another app sign in with them, and an API key can be read-only and switched off without changing anyone&apos;s password.
        </p>
        {sp.saved === "sensors" && (
          <Notice key={stamp} tone={declined.length ? "error" : "ok"} className="mt-5">
            <p>Sensor platforms saved.</p>
            {sensorLines.map((line) => (
              <p key={line} className="mt-1">
                {line}
              </p>
            ))}
          </Notice>
        )}
        {sp.saved === "keycheck" && (
          <Notice key={stamp} tone={checked && !checked.ok ? "error" : "ok"} className="mt-5">
            {checked ? checked.text : "Key checked. The answer is beside the key below."}
          </Notice>
        )}
        <form action={saveSensors} className="mt-5 space-y-4">
          <input type="hidden" name="slug" value={f.slug} />
          <KeepTyped id={`${f.slug}:profile:sensors`} done={sp.saved === "sensors"} />
          {sensorRows.map((s, i) => (
            <div key={i} role="group" aria-label={s.platform || "Add a platform"} className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-2 lg:grid-cols-[150px_1fr_220px_1.4fr]">
              <F id={`platform_${i}`} label="Platform">
                <select id={`platform_${i}`} name={`platform_${i}`} className="field" defaultValue={s.platform}>
                  <option value="">{s.platform ? "Remove" : "Choose one"}</option>
                  {LIVE_PLATFORMS.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </F>
              <F id={`account_${i}`} label="Account or site name">
                <input id={`account_${i}`} name={`account_${i}`} className="field" defaultValue={s.account} maxLength={120} autoComplete="off" />
              </F>
              <F id={`access_${i}`} label="How the consultant sees it">
                <select id={`access_${i}`} name={`access_${i}`} className="field" defaultValue={s.access || "Not set up yet"}>
                  {/* A value the list no longer offers stays chosen, so a save does not change it. */}
                  {s.access && !(ACCESS_OPTIONS as readonly string[]).includes(s.access) && <option value={s.access}>{s.access}</option>}
                  {ACCESS_OPTIONS.map((a) => (
                    <option key={a} value={a}>
                      {ACCESS_SHORT[a] ?? a}
                    </option>
                  ))}
                </select>
              </F>
              <div>
                <F id={`liveUrl_${i}`} label="Address of the live graphs" hint="Starts with https://">
                  <input
                    id={`liveUrl_${i}`}
                    name={`liveUrl_${i}`}
                    type="url"
                    // An http address is kept as https on the server; this stops anything that is not a web address before it is sent.
                    pattern={LIVE_LINK_PATTERN}
                    title="A web address that starts with https://"
                    className="field"
                    defaultValue={s.liveUrl}
                    maxLength={300}
                    placeholder="https://"
                    autoComplete="off"
                  />
                </F>
                {/* The address on file, to check it opens. A full-height line of its own
                    under the hint: a grown target here covered the box's lower edge, and a
                    tap meant for the box opened a tab. */}
                {s.liveUrl && (
                  <a href={s.liveUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-flare hover:underline">
                    Open the live graphs
                  </a>
                )}
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <F id={`note_${i}`} label="Note">
                  <input id={`note_${i}`} name={`note_${i}`} className="field" defaultValue={s.note} maxLength={300} placeholder="Which rooms it covers, who to ask for access." />
                </F>
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="label" htmlFor={`key_${i}`}>
                  API key from the vendor
                </label>
                {keysOn ? (
                  <>
                    <input
                      id={`key_${i}`}
                      name={`key_${i}`}
                      type="password"
                      className="field"
                      maxLength={400}
                      autoComplete="off"
                      aria-describedby={[s.key ? `key_${i}-file` : `key_${i}-hint`, s.key?.check ? `key_${i}-check` : ""].filter(Boolean).join(" ")}
                      placeholder={s.key ? `A key is on file, ending ${s.key.last4}. Type a new one to replace it.` : "Paste the key here"}
                    />
                    {s.key ? (
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                        <span className="flex items-center gap-1.5">
                          <StatusMark tone={s.key.check ? (s.key.check.ok ? "ok" : "warn") : "none"} label={s.key.check ? (s.key.check.ok ? "Last check passed." : "Last check failed.") : "Not checked yet."} size={10} />
                          <span id={`key_${i}-file`}>
                            On file since {fmtStamp(s.key.savedAt, f.timezone)}, ending {s.key.last4}.
                          </span>
                        </span>
                        {/* The label is the target, a full 44 px in the flow. A grown area on the
                            tick itself reached up into the key box, and a press there ticked it. */}
                        <label className="flex min-h-[44px] items-center gap-2">
                          <input type="checkbox" name={`keyRemove_${i}`} value="yes" className="h-6 w-6 shrink-0 accent-ember" />
                          Remove the key on file
                        </label>
                      </span>
                    ) : (
                      <span id={`key_${i}-hint`} className="hint">
                        {VENDOR_KEY_HELP[s.platform] ?? "Each vendor issues its own key. Choose the platform to see how to ask for it."}
                      </span>
                    )}
                    {s.key?.check && (
                      <span id={`key_${i}-check`} className={`mt-1 block text-xs ${s.key.check.ok ? "text-bone" : "text-warn"}`}>
                        {s.key.check.text}
                      </span>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted">{store.backend === "pglite-memory" ? "This is the demo, which keeps nothing between visits, so keys are not stored here." : "Keys can be stored once the consultant passcode is set on this deployment."}</p>
                )}
              </div>
            </div>
          ))}
          <SubmitButton>Save platforms</SubmitButton>
        </form>
        {saved.map((s, i) =>
          s.key && s.platform === "Aroya" ? (
            <form key={i} action={checkSensorKey} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <input type="hidden" name="slug" value={f.slug} />
              <input type="hidden" name="index" value={i} />
              <SubmitButton className="btn-ghost" pendingText="Asking Aroya…">
                Check the Aroya key
              </SubmitButton>
              <p className="text-sm text-muted">Asks Aroya whether the key works and which rooms it can see.</p>
            </form>
          ) : null
        )}
        <p className="mt-4 max-w-3xl text-xs text-muted">
          A stored key does not draw graphs yet. Pulling the readings is finished against the first real key for each vendor, because none of the three publishes what its readings look like without one. Until then, graphs come from an uploaded export on each room.
        </p>
      </section>

      {/* ── The task list ── */}
      <section id="tasks" className="card mt-8 scroll-mt-28 p-6">
        <p className="eyebrow">Task list</p>
        <h2 className="mt-2 text-xl text-bone">What every flower room is prompted with</h2>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          {f.tasks?.length ? "This facility has its own list." : "This is the standard list."} A line ticks itself when the information it asks for has been entered, and any line can be ticked by hand on the room.
        </p>
        {viewer === "rgs" && sp.saved === "tasks" && (
          <Notice key={stamp} className="mt-5">
            {f.tasks?.length ? "Task list saved. Every flower room now shows it." : "The standard list is back. Every flower room now shows it."}
          </Notice>
        )}
        {viewer === "rgs" ? (
          <>
            <form key={listKey(tasks)} action={saveTasks} className="mt-5">
              <input type="hidden" name="slug" value={f.slug} />
              <KeepTyped id={`${f.slug}:profile:tasks`} done={sp.saved === "tasks"} />
              {/* Before the rows, so it is read before the editing starts. */}
              <p className="text-xs text-muted">Clear a line to remove it. The two blank lines at the end are for new ones.</p>
              {/* Column names for the eye; each box carries its own name for a screen reader. */}
              <div aria-hidden="true" className="mt-3 hidden gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:grid sm:grid-cols-[1fr_180px_180px]">
                <span>Line</span>
                <span>How often</span>
                <span>What ticks it</span>
              </div>
              <div className="mt-3 space-y-5 sm:mt-2 sm:space-y-2">
                {taskRows.map((t, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1fr_180px_180px]">
                    <input type="hidden" name={`id_${i}`} value={t.id} />
                    <input name={`title_${i}`} aria-label={`Task ${i + 1}`} className="field" defaultValue={t.title} maxLength={140} placeholder={t.title ? "" : "Add a line"} />
                    <select name={`cadence_${i}`} aria-label={`Task ${i + 1}, how often`} className="field" defaultValue={t.cadence}>
                      {(Object.keys(CADENCE) as (keyof typeof CADENCE)[]).map((c) => (
                        <option key={c} value={c}>
                          {CADENCE[c]}
                        </option>
                      ))}
                    </select>
                    <select name={`auto_${i}`} aria-label={`Task ${i + 1}, what ticks it`} className="field" defaultValue={t.auto}>
                      {(Object.keys(AUTO_SHORT) as (keyof typeof AUTO_SHORT)[]).map((a) => (
                        <option key={a} value={a}>
                          {AUTO_SHORT[a]}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <SubmitButton className="btn-primary mt-4">Save the list</SubmitButton>
            </form>
            {f.tasks?.length ? (
              <form action={saveTasks} className="mt-3">
                <input type="hidden" name="slug" value={f.slug} />
                <input type="hidden" name="reset" value="yes" />
                {/* Replacing the facility's own list cannot be undone, so it takes a second press. */}
                <ConfirmButton className="btn-ghost" confirmText="Press again to replace this list" pendingText="Replacing…">
                  Go back to the standard list
                </ConfirmButton>
              </form>
            ) : null}
          </>
        ) : (
          <ul className="mt-4 divide-y divide-line text-sm">
            {tasks.map((t) => (
              <li key={t.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
                <span className="text-bone">{t.title}</span>
                <span className="text-xs text-muted">
                  {CADENCE[t.cadence]} · {AUTO_LABEL[t.auto]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PeopleCard facility={f} who={who} saved={sp.saved} problem={sp.perr} />

      {viewer === "rgs" && <PasscodeReset slug={f.slug} minLength={PASSCODE_MIN} />}
    </Shell>
  );
}

type Box = ReactElement<{ "aria-describedby"?: string; "aria-invalid"?: boolean; className?: string }>;

/**
 * A labelled box. Its hint, and the refusal when this box is the one at
 * fault (`invalid` is the id of that message), are tied to it, so a screen
 * reader reads them with the box: printed under it alone, they were never
 * heard. Ids repeat per sensor row (liveUrl_0, liveUrl_1), and so do the
 * hint ids made from them.
 */
function F({ id, label, hint, invalid, children }: { id: string; label: string; hint?: ReactNode; invalid?: string; children: Box }) {
  const hintId = hint ? `${id}-hint` : undefined;
  const describedBy = [invalid, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {cloneElement(children, {
        "aria-describedby": describedBy,
        "aria-invalid": invalid ? true : undefined,
        className: invalid ? `${children.props.className ?? ""} border-alert` : children.props.className,
      })}
      {hint && (
        <span id={hintId} className="hint">
          {hint}
        </span>
      )}
    </div>
  );
}
