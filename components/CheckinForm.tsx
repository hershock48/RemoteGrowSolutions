"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { unstable_isUnrecognizedActionError, unstable_rethrow, useRouter } from "next/navigation";
import KeepTyped from "./KeepTyped";
import Notice from "./Notice";
import SubmitButton from "./SubmitButton";
import VideoField from "./VideoField";
import { setInputFile, shrinkImage } from "./shrinkImage";
import { saveCheckin } from "@/app/f/actions";
import { entryError, entrySaved, judgeReading, photoExt, photoKind, PHOTO_MAX_BYTES, readNumber, zoneBoxName, ZONE_PARTS, ZONE_SLOTS, type Judged, type Limits, type VideoAfter } from "@/lib/entry";
import { irrigation, ml, pct } from "@/lib/irrigation";
import { CHECKIN_FIELDS, GROUPS, type FieldDef } from "@/lib/site";
import type { Checkin, Room } from "@/lib/types";

/**
 * The day's entry for one room. One record per room per day: come back later
 * and add to it. Every box already filled shows what is saved, so changing a
 * box corrects it and emptying one takes that reading out, with one exception
 * the action handles: a form that is out of date takes only the boxes the
 * person changed (`changed`), and never takes a reading out.
 *
 * Runoff is entered by feed zone, the way the paper log does it: two plants
 * spread across the zone, a whole-row collection where the room is plumbed
 * for one, or both. The day's applied volume comes from the P1 and P2
 * schedule on the room profile, so nobody retypes shot counts; a room with no
 * schedule yet still gets the two shot boxes.
 *
 * NOTHING TYPED IS LOST. The form is sent from here rather than by the
 * browser, so a save that fails (the wifi dropped, the server fell over)
 * leaves the form on screen with what was typed and a sentence saying so. A
 * refusal lands back on the same form without emptying it. KeepTyped keeps a
 * copy on the phone until a save is confirmed, and offers it back if the page
 * is left or reloaded first. With scripts off it is a plain form posting to
 * saveCheckin, which does the same sums and the same checks.
 */

type Preview = { url: string; name: string; size: number };
type Spec = { lim: Limits; ph: boolean; ref?: { last?: number; target?: [number, number] } };

/** Next hands a redirect back to the caller as an error, after the router has already moved to it. */
const routerMoved = (e: unknown) => {
  try {
    unstable_rethrow(e);
    return false;
  } catch {
    return true;
  }
};

type Trouble = { kind: "offline" | "server" | "stale"; times: number };

/** The id of the form the video's Remove sends. It sits outside the entry form (see VideoField). */
const REMOVE_VIDEO = "video-remove";

/**
 * The boxes the person changed: a reading that reads as another number than
 * the page drew in it, or the observations. Read from the boxes' own drawn
 * values, so a box put back by KeepTyped counts as changed and one the page
 * drew again after a save does not.
 */
const changedBoxes = (form: HTMLFormElement) =>
  Array.from(form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[data-reading], textarea[name]"))
    .filter((el) => (el instanceof HTMLTextAreaElement ? el.value.trim() !== el.defaultValue.trim() : readNumber(el.value).value !== readNumber(el.defaultValue).value))
    .map((el) => el.name);

const LABELS: Record<string, string> = Object.fromEntries(CHECKIN_FIELDS.map((f) => [f.id, f.label]));
const ZONE_BOX = /^z(\d{1,2})_(a|b|row)_(ec|ph|ml)$/;
const fileStyle =
  "block w-full text-sm text-muted file:mr-3 file:min-h-[44px] file:rounded-full file:border file:border-edge file:bg-ink file:px-4 file:py-2 file:text-sm file:font-semibold file:text-bone disabled:opacity-50";

/**
 * Boxes behind one line that opens them. On an advisory room that is the
 * runoff reads and the substrate boxes together; on a flower room, since
 * 2026-12-22, each of the two has its own line. The boxes stay in the form
 * while it is shut, so what they hold is still sent and KeepTyped still keeps
 * it. With `when` false this draws its children as they are.
 */
function Fold({ when, open, title, note, children }: { when: boolean; open: boolean; title: string; note: string; children: ReactNode }) {
  if (!when) return <>{children}</>;
  return (
    <details
      className="group"
      open={open || undefined}
      // A box in here that fails its check must be on screen for the browser to point at it.
      onInvalidCapture={(e) => {
        e.currentTarget.open = true;
      }}
      // Nobody can type in a shut fold, so a box changing in one is the form
      // putting kept text back (KeepTyped). Open it, so what will be saved is on screen.
      onInput={(e) => {
        if (!e.currentTarget.open) e.currentTarget.open = true;
      }}
      onChange={(e) => {
        if (!e.currentTarget.open) e.currentTarget.open = true;
      }}
    >
      <summary className="card flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-semibold text-bone [&::-webkit-details-marker]:hidden">
        <span>
          {title} <span className="font-normal text-muted">({note})</span>
        </span>
        <span aria-hidden="true" className="text-flare transition-transform group-open:rotate-90 motion-reduce:transition-none">
          ▸
        </span>
      </summary>
      <div className="mt-6 space-y-6">{children}</div>
    </details>
  );
}

export default function CheckinForm({
  slug,
  room,
  day,
  dayLabel,
  existing,
  previous,
  previousLabel,
  dayOfFlower,
  photos,
  scheduleMl,
  feeds,
  guideHref,
  roomHref,
  err,
  saved,
}: {
  slug: string;
  room: Room;
  day: string;
  /** "Sat Nov 28", for the line beside Save. */
  dayLabel: string;
  existing?: Checkin;
  previous?: Checkin;
  /** The day of `previous`, as the feed button names it: "Mon Dec 21". */
  previousLabel?: string;
  dayOfFlower?: number;
  photos: boolean;
  /** The day's applied volume per plant from the room's schedule, or 0 when it has none. */
  scheduleMl: number;
  feeds: number;
  guideHref: string;
  /** The room's page, where a confirmed save lands. */
  roomHref: string;
  err?: string;
  saved?: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const zones = Math.max(1, Math.floor(room.feedZones ?? 1));
  const t = room.targets;
  const hasSchedule = scheduleMl > 0;

  /* ---------------- photos ---------------- */

  const [photoNote, setPhotoNote] = useState("");
  const [sheetNote, setSheetNote] = useState("");
  const [photoPick, setPhotoPick] = useState<Preview | null>(null);
  const [sheetPick, setSheetPick] = useState<Preview | null>(null);
  // Photos are made smaller on the phone before they are sent (shrinkImage.ts
  // says why). Save waits the second or two that takes.
  const [shrinking, setShrinking] = useState(0);
  // How many photos are being made smaller right now. A ref as well as the
  // state above, because the check on the two together has to know, at the
  // moment one finishes, whether the other is still on its way down.
  const inFlight = useRef(0);
  const pick = async (input: HTMLInputElement, say: (s: string) => void, show: (p: Preview | null) => void) => {
    const file = input.files?.[0];
    say("");
    show(null);
    if (!file) return;
    // Before the wait starts, or Save would be held for a file that goes nowhere.
    if (file.size === 0) {
      input.value = "";
      say("That photo is empty, so it was not attached. Take it again.");
      return;
    }
    setShrinking((n) => n + 1);
    inFlight.current += 1;
    let settled = false;
    try {
      // A type the site does not keep comes back as JPEG wherever the phone can read it.
      const small = await shrinkImage(file);
      // Another photo was picked in this box while this one was being made
      // smaller. That pick has its own turn here; this one must not put the
      // older photo back over it.
      if (input.files?.[0] !== file) return;
      if (small !== file) setInputFile(input, small);
      // Checked here because a file the server cannot take would otherwise be
      // found out only after Save.
      const now = input.files?.[0];
      inFlight.current -= 1;
      settled = true;
      if (!now) return;
      // The canopy photo and the sheet photo ride in the same request, so the
      // limit is on the two together, not on each. While the other one is
      // still being made smaller its size is the camera's, not the size it
      // will be sent at, so the last of the two to finish is the one that
      // judges the pair.
      const other = input.form?.elements.namedItem(input.name === "sheet" ? "photo" : "sheet");
      const otherSize = inFlight.current === 0 && other instanceof HTMLInputElement ? (other.files?.[0]?.size ?? 0) : 0;
      if (!photoExt(now.type)) {
        input.value = "";
        const kind = photoKind(now);
        say(`${kind ? `This photo is a ${kind} file.` : "This file is not a photo the form can send."} The form sends only JPEG, PNG, WebP or HEIC, so it was not attached. The rest of the entry still saves.`);
      } else if (now.size > PHOTO_MAX_BYTES) {
        input.value = "";
        say(`That photo is ${(now.size / 1048576).toFixed(1)} MB. The limit is 4 MB, so it was not attached. Lower the camera's resolution or send it another way.`);
      } else if (otherSize && now.size + otherSize > PHOTO_MAX_BYTES) {
        input.value = "";
        say(`With the other photo on this entry that comes to ${((now.size + otherSize) / 1048576).toFixed(1)} MB, and the two together must stay under 4 MB. This one was not attached. Save the entry, then add this photo and save again.`);
      } else show({ url: URL.createObjectURL(now), name: now.name, size: now.size });
    } finally {
      if (!settled) inFlight.current -= 1;
      setShrinking((n) => n - 1);
    }
  };
  useEffect(() => () => void (photoPick && URL.revokeObjectURL(photoPick.url)), [photoPick]);
  useEffect(() => () => void (sheetPick && URL.revokeObjectURL(sheetPick.url)), [sheetPick]);

  /* ---------------- the boxes ---------------- */

  const range = (id: string): [number, number] | undefined =>
    id === "tempF" ? t.tempF : id === "rh" ? t.rh : id === "ppfd" ? t.ppfd : id === "co2" ? t.co2 : id === "feedEc" ? t.feedEc : undefined;
  const lastOf = (id: string) => {
    const v = previous?.[id as keyof Checkin];
    return typeof v === "number" ? v : undefined;
  };
  // What a box can hold and what its reading is compared with.
  const specFor = (name: string): Spec | null => {
    const f = CHECKIN_FIELDS.find((d) => d.id === name);
    if (f) return { lim: f, ph: f.id === "feedPh", ref: { last: lastOf(f.id), target: range(f.id) } };
    const m = ZONE_BOX.exec(name);
    if (!m) return null;
    const part = ZONE_PARTS.find((p) => p.k === m[3])!;
    const slot = ZONE_SLOTS.find((s) => s.k === m[2])!;
    const before = previous?.zones?.find((r) => r.zone === Number(m[1]) && r.source === slot.source && r.n === slot.n);
    const last = part.k === "ec" ? (before?.ec ?? previous?.runoffEc) : part.k === "ml" ? (before?.ml ?? previous?.runoffMl) : undefined;
    return { lim: part, ph: part.k === "ph", ref: { last } };
  };
  // The line under each box. An error also stops the save (the browser's own
  // check, with these words); a warning is only said.
  const [msgs, setMsgs] = useState<Record<string, Judged>>({});
  const check = (el: HTMLInputElement, how: "all" | "error" | "keep") => {
    const spec = specFor(el.name);
    if (!spec) return;
    const j = judgeReading(el.value, spec.lim, spec.ref, spec.ph);
    el.setCustomValidity(j.error ?? "");
    setMsgs((m) => {
      const said = el.name in m;
      const say = how === "all" || (how === "error" && !!j.error) || (how === "keep" && said);
      if (!say) return m;
      if (!j.error && !j.warn) {
        if (!said) return m;
        const next = { ...m };
        delete next[el.name];
        return next;
      }
      return { ...m, [el.name]: j };
    });
  };

  /* ---------------- the video, and the entry's save time ---------------- */

  const [video, setVideo] = useState<{ busy: boolean; pct: number | null }>({ busy: false, pct: null });
  const removeVideo = useRef<(() => Promise<void>) | null>(null);
  // The save time of the entry these boxes were filled from (see `seen` in
  // saveCheckin). Held in state: React puts a hidden box's first value back
  // on every redraw.
  const [seen, setSeen] = useState(existing?.at ?? 0);
  const lastAt = useRef(existing?.at ?? 0);
  const videoSaved = (at: number) => {
    // A video landing, or its removal, does not make an out-of-date form current.
    const was = lastAt.current;
    lastAt.current = at;
    setSeen((s) => (s === was ? at : s));
  };

  // A save made while the video was going up stays here (saved=entry), and
  // the room page opens once the video is on. The save's answer and the
  // upload's end come in either order, so the upload's last outcome is kept.
  // `after` is what the notice says; held here, since the address drops
  // saved= (below) and a redraw forgets it.
  const upload = useRef<"none" | VideoAfter>("none");
  const [after, setAfter] = useState<VideoAfter | null>(null);
  const afterRef = useRef(after);
  const typedSince = useRef(false);
  const settle = (state: VideoAfter) => {
    afterRef.current = state;
    setAfter(state);
  };
  const videoBusy = (busy: boolean, attached?: boolean) => {
    setVideo((v) => ({ ...v, busy }));
    upload.current = busy ? "going" : attached ? "on" : "lost";
    if (afterRef.current) settle(upload.current);
  };
  useEffect(() => {
    // The video may have landed, or failed, before the save answered. With no
    // upload in this page's life (an address typed by hand) there is nothing to wait for.
    if (saved === "entry" && !afterRef.current && upload.current !== "none") settle(upload.current);
    if (!saved || !existing) return;
    // The form landed back here after a save, so the boxes hold what was saved.
    setSeen(existing.at);
    lastAt.current = existing.at;
  }, [saved, existing]);

  // A saved= in the address speaks for that moment only. Taken off, a reload
  // does not repeat it, and KeepTyped keeps anything typed after it.
  useEffect(() => {
    if (!saved || !new URLSearchParams(window.location.search).has("saved")) return;
    const u = new URL(window.location.href);
    u.searchParams.delete("saved");
    window.history.replaceState(null, "", `${u.pathname}${u.search}${u.hash}`);
  }, [saved]);

  // With the readings and the video both saved, the day is complete. It moves
  // on from this form only, never from under somebody typing in it, and never
  // from another page: a video that lands after a tap away finds this form
  // gone, and once pulled the person off the page they had gone to. After the
  // effect above, since Next's router takes that address change for a move of
  // its own and dropped a move made in the same turn.
  useEffect(() => {
    // The day rides along, as on the server's own landing, so a day caught up later is named there (the room page names it only when it is before today).
    if (after === "on" && !typedSince.current) router.push(`${roomHref}?saved=checkin&day=${day}#tasks`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the upload settles; the room, the day and the router do not change while this form is on screen
  }, [after]);

  // A photo the server left off is no use still picked: the next save would send it again.
  useEffect(() => {
    const off = saved === "photos" ? ["photo", "sheet"] : saved === "photo" || saved === "sheet" ? [saved] : [];
    for (const name of off) {
      const el = formRef.current?.elements.namedItem(name);
      if (el instanceof HTMLInputElement) el.value = "";
    }
    if (off.includes("photo")) setPhotoPick(null);
    if (off.includes("sheet")) setSheetPick(null);
  }, [saved]);

  // Files picked before this script ran were never made smaller or checked,
  // and boxes filled before it (or by the server) never had their check.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const photo = form.elements.namedItem("photo");
    if (photo instanceof HTMLInputElement && photo.files?.length) void pick(photo, setPhotoNote, setPhotoPick);
    const sheet = form.elements.namedItem("sheet");
    if (sheet instanceof HTMLInputElement && sheet.files?.length) void pick(sheet, setSheetNote, setSheetPick);
    for (const el of Array.from(form.querySelectorAll<HTMLInputElement>("input[data-reading]"))) if (el.value) check(el, "error");
    // Once, for what the page was drawn with.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on purpose
  }, []);

  /* ---------------- the live runoff figure ---------------- */

  const [live, setLive] = useState<{ daily: number; runoff: number | null }>({
    daily: hasSchedule ? scheduleMl : (existing?.feedMl ?? 0),
    runoff: existing?.runoffPct ?? null,
  });
  const recalc = (form: HTMLFormElement) => {
    const fd = new FormData(form);
    const n = (k: string) => readNumber(String(fd.get(k) ?? "")).value;
    const daily = hasSchedule
      ? scheduleMl
      : irrigation({ emittersPerPlant: room.emittersPerPlant, emitterGph: room.emitterGph, shotMin: n("shotMin") ?? 0, shotsPerDay: n("shotsPerDay") ?? 0 }).dailyMl;
    const plants: number[] = [];
    for (let z = 1; z <= zones; z++) for (const k of ["a", "b"]) {
      const v = n(`z${z}_${k}_ml`);
      if (v !== undefined && Number.isFinite(v)) plants.push(v);
    }
    const mean = plants.length ? plants.reduce((a, b) => a + b, 0) / plants.length : null;
    setLive({ daily, runoff: mean !== null && daily > 0 ? (mean / daily) * 100 : null });
  };

  /* ---------------- the save ---------------- */

  const [saving, startSave] = useTransition();
  // Why the last send saved nothing, and how many sends in a row failed that way.
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const failed = useRef<Trouble | null>(null);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    const submitter = (e.nativeEvent as SubmitEvent).submitter ?? null;
    // Sent from here, not by the browser: a send that fails leaves the form
    // as it is. React shows the form as sending all the same (useFormStatus),
    // and never empties it, since it is not React's action that runs.
    e.preventDefault();
    setTrouble(null);
    const fd = new FormData(form, submitter);
    // On a form somebody saved over since it was drawn, only these count (see saveCheckin).
    fd.set("changed", changedBoxes(form).join(" "));
    // Saved while the video is still going up: stay here until it lands.
    if (video.busy) fd.set("stay", "1");
    // What is typed after this is not in this save (see settle).
    typedSince.current = false;
    startSave(async () => {
      try {
        await saveCheckin(fd);
      } catch (x) {
        // A redirect is the save landing (the room, or this form with a sentence).
        if (routerMoved(x)) {
          failed.current = null;
          return;
        }
        // A page left open across an update of the site asks for a save the
        // server no longer has, and trying again fails the same way.
        const kind: Trouble["kind"] = unstable_isUnrecognizedActionError(x) ? "stale" : navigator.onLine === false || x instanceof TypeError ? "offline" : "server";
        failed.current = { kind, times: failed.current?.kind === kind ? failed.current.times + 1 : 1 };
        setTrouble(failed.current);
      }
    });
  };
  const retry = () => {
    const form = formRef.current;
    const save = form?.querySelector<HTMLButtonElement>("#entry-save");
    if (form && save) form.requestSubmit(save);
  };

  // While the save bar is pinned to the foot of the screen, a box that takes
  // focus scrolls clear of it. The page's scroll-padding follows the bar's
  // height (it grows when it holds a notice) and says where a box lands; the
  // controls' scroll-margin (on the form below) makes the browser scroll at
  // all, since a box fully on screen but under the bar counted as visible.
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const before = root.style.scrollPaddingBottom;
    const fit = () => {
      root.style.scrollPaddingBottom = getComputedStyle(bar).position === "sticky" ? `${Math.ceil(bar.getBoundingClientRect().height) + 16}px` : before;
    };
    const watch = new ResizeObserver(fit);
    watch.observe(bar);
    window.addEventListener("resize", fit);
    fit();
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", fit);
      root.style.scrollPaddingBottom = before;
    };
  }, []);

  /* ---------------- drawing ---------------- */

  const fieldsFor = (g: FieldDef["group"]) => CHECKIN_FIELDS.filter((f) => f.group === g && !(hasSchedule && (f.id === "shotMin" || f.id === "shotsPerDay")));
  const said = (name: string) => msgs[name];
  const bad = (name: string) => !!said(name)?.error || (err === name && !said(name));
  const number = (f: FieldDef) => {
    const now = existing?.[f.id as keyof Checkin];
    const r = range(f.id);
    const last = lastOf(f.id);
    const hint = [r ? `Target ${r[0]} to ${r[1]}.` : "", last !== undefined ? `Last ${last}.` : ""].filter(Boolean).join(" ");
    const m = said(f.id);
    const line = m?.error ?? m?.warn ?? (err === f.id ? "Check this number." : "");
    const ids = [hint ? `c-${f.id}-hint` : "", line ? `c-${f.id}-msg` : ""].filter(Boolean).join(" ");
    return (
      <div key={f.id}>
        <label className="label" htmlFor={`c-${f.id}`}>
          {f.label}
          {f.unit ? <span className="font-normal text-muted"> {f.unit}</span> : null}
        </label>
        <input
          id={`c-${f.id}`}
          name={f.id}
          className="field"
          type="text"
          inputMode={f.places ? "decimal" : "numeric"}
          autoComplete="off"
          spellCheck={false}
          data-reading=""
          defaultValue={typeof now === "number" ? String(now) : ""}
          aria-describedby={ids || undefined}
          aria-invalid={bad(f.id) || undefined}
          onBlur={(e) => check(e.currentTarget, "all")}
          onInvalid={(e) => check(e.currentTarget, "all")}
        />
        {hint && (
          <span id={`c-${f.id}-hint`} className="hint">
            {hint}
          </span>
        )}
        {line && (
          <span id={`c-${f.id}-msg`} className={bad(f.id) ? "error" : "mt-1 block text-sm text-warn"}>
            {line}
          </span>
        )}
      </div>
    );
  };
  const read = (z: number, source: string, n: number) => existing?.zones?.find((r) => r.zone === z && r.source === source && r.n === n);
  const errText = entryError(err, LABELS);
  // After saved=entry the notice follows the video, and outlives the address's saved=.
  const savedText = after ? entrySaved("entry", { video: after }) : entrySaved(saved, { video: video.busy ? "going" : undefined, picked: (photoPick ? 1 : 0) + (sheetPick ? 1 : 0) });
  const status =
    shrinking > 0
      ? "Preparing the photo…"
      : video.busy
        ? after
          ? `Readings saved. Video ${video.pct ?? 0}%, keep this page open.`
          : `Video uploading, ${video.pct ?? 0}%. You can save now.`
        : `${room.name}, ${dayLabel}`;

  /* A veg, mother or clone room is advisory (README): it takes an entry when
     there is something to report. So its form leads with what was seen and
     the photo, then the environment and the feed, and folds the runoff reads
     and substrate boxes away until they are wanted. A flower room's form is
     as it was. The fold opens by itself when the day's entry already has one
     of those readings or a refusal points at one, so nothing saved is hidden. */
  const advisory = room.kind !== "flower";
  const foldOpen = !!existing?.zones?.length || !!existing?.sheetUrl || fieldsFor("substrate").some((f) => existing?.[f.id as keyof Checkin] !== undefined) || /^z\d/.test(err ?? "") || fieldsFor("substrate").some((f) => f.id === err);
  /* A flower room's form, since 2026-12-22 (the review Jake sent, through
     Kevin: "dozens of manual input fields"). The sheet photo is the day's
     runoff, so the zone boxes, nine to a zone, wait behind one line. They are
     open when today's entry already has a typed read, when a refusal points
     at one, and where there is nowhere to keep a photo. The substrate boxes
     are open for a room whose last entry had one typed, and shut for a room
     that reads substrate on its sensors. */
  const zonesOpen = !photos || !!existing?.zones?.length || /^z\d/.test(err ?? "");
  const hasSubstrate = (c?: Checkin) => fieldsFor("substrate").some((f) => c?.[f.id as keyof Checkin] !== undefined);
  const substrateOpen = hasSubstrate(existing) || hasSubstrate(previous) || fieldsFor("substrate").some((f) => f.id === err);
  /* The feed rarely changes from one day to the next, so one press puts the
     last entry's feed numbers in the boxes, where the grower sees them before
     saving. Offered while a feed box that the last entry filled is empty. */
  const feedIds = fieldsFor("irrigation")
    .map((f) => f.id)
    .filter((id) => typeof previous?.[id as keyof Checkin] === "number" && existing?.[id as keyof Checkin] === undefined);
  const fillFeed = () => {
    const form = formRef.current;
    if (!form || !previous) return;
    for (const id of feedIds) {
      const box = form.elements.namedItem(id);
      if (!(box instanceof HTMLInputElement) || box.value.trim()) continue;
      box.value = String(previous[id as keyof Checkin]);
      // The form's own onInput reads it as typed: the range check, the runoff sum, KeepTyped.
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  const observations = (
    <fieldset className="card p-5">
      <legend className="eyebrow px-1">Observations</legend>
      <label className="label mt-3" htmlFor="observations">
        Plant health, what you saw, what you changed
      </label>
      <textarea id="observations" name="observations" className="field" maxLength={3000} defaultValue={existing?.observations ?? ""} placeholder="Visible issues, feed changes, irrigation problems, alarms, crop development." />
      <div className="mt-4">
        <label className="label" htmlFor="photo">
          Canopy photo, the whole room
        </label>
        {photos ? (
          <>
            {existing?.photoUrl && <OnFile url={existing.photoUrl} what="photo" remove="photoRemove" />}
            <input id="photo" name="photo" type="file" accept="image/*" aria-describedby="photo-hint photo-note" onChange={(e) => void pick(e.currentTarget, setPhotoNote, setPhotoPick)} className={fileStyle} />
            <span id="photo-hint" className="hint">
              Same spot, same framing every time. It is made smaller on the phone before it is sent.
              {existing?.photoUrl ? " A new photo replaces the one on file." : ""}
            </span>
            {photoPick && <Picked key={photoPick.url} p={photoPick} />}
            <span id="photo-note" role="status" className={photoNote ? "error" : "sr-only"}>
              {photoNote}
            </span>
          </>
        ) : (
          <p className="text-sm text-muted">Photo uploads are not switched on for this deployment yet. The entry saves without one.</p>
        )}
      </div>
      <VideoField
        slug={slug}
        roomId={room.id}
        day={day}
        enabled={photos}
        initialUrl={existing?.videoUrl}
        onBusy={videoBusy}
        onProgress={(p) => setVideo((v) => ({ ...v, pct: p }))}
        onSaved={videoSaved}
        removeForm={REMOVE_VIDEO}
        removeRef={removeVideo}
      />
    </fieldset>
  );

  /* The photo of the paper runoff sheet. On a flower room it is the first thing
     on the form (Jake, through Kevin, 2026-12-22): a grower who filled in the
     paper sheet hands it in with one photo and is not sent past forty boxes to
     find where. On an advisory room runoff is optional, so it stays with the
     runoff reads in the fold. Drawn once either way: the box has one id. */
  const sheetBox = (
    <>
      <label className={advisory ? "label" : "label mt-3"} htmlFor="sheet">
        {advisory ? "Or a photo of the paper runoff sheet" : "A photo of the paper runoff sheet"}
      </label>
      {photos ? (
        <>
          {existing?.sheetUrl && <OnFile url={existing.sheetUrl} what="sheet photo" remove="sheetRemove" />}
          <input
            id="sheet"
            name="sheet"
            type="file"
            accept="image/*"
            aria-describedby="sheet-hint sheet-note"
            onChange={(e) => void pick(e.currentTarget, setSheetNote, setSheetPick)}
            className={fileStyle}
          />
          <span id="sheet-hint" className="hint">
            Fill the frame with the sheet, in good light. The photo counts as the day&apos;s runoff on the checklist. The charts and the out-of-range flags only read typed numbers, so type them {advisory ? "" : "below "}as well when you can.
            {existing?.sheetUrl ? " A new photo replaces the one on file." : ""}
          </span>
          {sheetPick && <Picked key={sheetPick.url} p={sheetPick} />}
          <span id="sheet-note" role="status" className={sheetNote ? "error" : "sr-only"}>
            {sheetNote}
          </span>
        </>
      ) : (
        <p className="text-sm text-muted">Photo uploads are not switched on for this site yet. Type the reads {advisory ? "above" : "below"}.</p>
      )}
    </>
  );

  return (
    <>
    <form
      ref={formRef}
      action={saveCheckin}
      onSubmit={onSubmit}
      className="space-y-6 max-lg:[&_fieldset_:is(a,button,input,textarea)]:scroll-mb-24"
      onInput={(e) => {
        const el = e.target;
        typedSince.current = true;
        if (el instanceof HTMLInputElement && el.dataset.reading !== undefined) check(el, "keep");
        recalc(e.currentTarget);
      }}
      onFocus={(e) => {
        // Focus moved by a script or a screen reader reveals only a text box's
        // caret, which can leave the box half under the pinned bar.
        const el = e.target;
        const bar = barRef.current;
        if (!bar || bar.contains(el) || getComputedStyle(bar).position !== "sticky") return;
        if (el.getBoundingClientRect().bottom > bar.getBoundingClientRect().top) el.scrollIntoView({ block: "nearest" });
      }}
    >
      {/* typedOnly: the copy holds only the boxes typed in, so putting it back
          over an entry saved since never brings back older values of the
          boxes nobody touched. */}
      <KeepTyped id={`${slug}:entry:${room.id}:${day}`} storage="local" done={!!savedText} typedOnly savedElsewhere offerUnsent />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="roomId" value={room.id} />
      <input type="hidden" name="day" value={day} />
      {/* The save time of the entry these boxes were filled from. See saveCheckin. */}
      <input type="hidden" name="seen" value={seen} />

      {/* Hidden while a send is out, so the same refusal twice is said twice. */}
      {errText && !saving && !trouble && <Notice tone="error">{errText}</Notice>}
      {savedText && <Notice tone={after === "lost" || (!after && saved !== "entry") ? "info" : "ok"}>{savedText}</Notice>}

      {advisory && <p className="max-w-2xl text-sm text-muted">An advisory room. Fill in what you have, and leave the rest empty. Nothing here is required.</p>}
      {advisory && observations}

      {!advisory && (
        <fieldset className="card p-5">
          <legend className="eyebrow px-1">Runoff sheet</legend>
          {sheetBox}
        </fieldset>
      )}

      <fieldset className="card p-5">
        <legend className="eyebrow px-1">{GROUPS.environment}</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{fieldsFor("environment").map(number)}</div>
      </fieldset>

      <fieldset className="card p-5">
        <legend className="eyebrow px-1">{GROUPS.irrigation}</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{fieldsFor("irrigation").map(number)}</div>
        {feedIds.length > 0 && previous && (
          <button type="button" className="btn-small hit mt-3" onClick={fillFeed}>
            Same feed as {previousLabel ?? "the last entry"}
          </button>
        )}
        <p className="mt-3 text-sm text-muted">
          {hasSchedule
            ? `From the room profile: ${feeds} feeds a day, ${ml(scheduleMl)} mL per plant, through ${room.emittersPerPlant} dripper${room.emittersPerPlant === 1 ? "" : "s"} at ${room.emitterGph} GPH.`
            : advisory
              ? `Enter the shots if the room was fed today. ${room.emittersPerPlant} dripper${room.emittersPerPlant === 1 ? "" : "s"} at ${room.emitterGph} GPH per plant.`
              : `No P1 and P2 schedule on the room profile yet, so enter today's shots. ${room.emittersPerPlant} dripper${room.emittersPerPlant === 1 ? "" : "s"} at ${room.emitterGph} GPH per plant.`}
        </p>
      </fieldset>

      <Fold when={advisory} open={foldOpen} title="Runoff reads and substrate" note="optional, for a day you took them">
      <Fold when={!advisory} open={zonesOpen} title="Type the runoff reads" note={`${zones * ZONE_SLOTS.length * ZONE_PARTS.length} boxes, for the charts and the flags`}>
      <fieldset className="card p-5">
        <legend className="eyebrow px-1">Runoff by feed zone</legend>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Two plants in every zone, spread apart, or a whole-row collection where the bench drains to one point. No runoff from a plant: enter 0 for mL and leave EC and pH blank.{" "}
          <a href={guideHref} className="font-semibold text-flare hover:underline">
            How to take a runoff read
          </a>
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {Array.from({ length: zones }, (_, i) => i + 1).map((z) => {
            const notes = Object.entries(msgs).filter(([name]) => name.startsWith(`z${z}_`));
            return (
              <div key={z} role="group" aria-label={`Zone ${z}`} className="rounded-lg border border-line p-3">
                <p className="font-display text-base font-bold text-bone">Zone {z}</p>
                {/* On a phone the read name sits above its three boxes, so a box is
                    wide enough to show the number typed into it. Each box also
                    says what it takes, inside it, until something is typed. */}
                <div className="mt-2 grid grid-cols-3 items-center gap-x-2 gap-y-2 sm:grid-cols-[4.5rem_1fr_1fr_1fr]">
                  <span className="hidden sm:block" />
                  {ZONE_PARTS.map((p) => (
                    <span key={p.k} className="text-[12px] font-semibold text-muted" aria-hidden="true">
                      {p.label}
                    </span>
                  ))}
                  {ZONE_SLOTS.map((s) => {
                    const r = read(z, s.source, s.n);
                    return (
                      <div key={s.k} className="contents">
                        <span className="col-span-3 -mb-1 text-[13px] text-muted sm:col-span-1 sm:mb-0">{s.name}</span>
                        {ZONE_PARTS.map((p) => {
                          const name = `z${z}_${s.k}_${p.k}`;
                          return (
                            <input
                              key={p.k}
                              name={name}
                              aria-label={`Zone ${z}, ${s.name}, ${p.label}`}
                              placeholder={p.label}
                              className="field !px-2 placeholder:text-muted"
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              spellCheck={false}
                              data-reading=""
                              defaultValue={r?.[p.k] ?? ""}
                              aria-describedby={said(name) || err === name ? `${name}-msg` : undefined}
                              aria-invalid={bad(name) || undefined}
                              onBlur={(e) => check(e.currentTarget, "all")}
                              onInvalid={(e) => check(e.currentTarget, "all")}
                            />
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
                {(notes.length > 0 || ZONE_BOX.exec(err ?? "")?.[1] === String(z)) && (
                  <ul className="mt-2 space-y-1">
                    {notes.map(([name, m]) => (
                      <li key={name} id={`${name}-msg`} className={m.error ? "text-sm font-semibold text-alert" : "text-sm text-warn"}>
                        {zoneBoxName(name)}: {m.error ?? m.warn}
                      </li>
                    ))}
                    {err && !said(err) && ZONE_BOX.exec(err)?.[1] === String(z) && (
                      <li id={`${err}-msg`} className="text-sm font-semibold text-alert">
                        {zoneBoxName(err)}: check this number.
                      </li>
                    )}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2" aria-live="polite">
          <Stat label="Daily feed" value={live.daily > 0 ? `${ml(live.daily)} mL per plant` : "Enter shots above"} />
          <Stat
            label="Runoff"
            value={live.runoff === null ? "Enter the plant volumes" : pct(live.runoff)}
            tone={live.runoff === null ? undefined : live.runoff >= t.runoffPct[0] && live.runoff <= t.runoffPct[1] ? "ok" : "warn"}
            sub={`Target ${t.runoffPct[0]} to ${t.runoffPct[1]}%, from the plant reads`}
          />
        </dl>
        {advisory && <div className="mt-4 rounded-lg border border-line p-3">{sheetBox}</div>}
      </fieldset>
      </Fold>

      <Fold when={!advisory} open={substrateOpen} title="Substrate readings" note="for a room read by hand, not by its sensors">
      <fieldset className="card p-5">
        <legend className="eyebrow px-1">{GROUPS.substrate}</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{fieldsFor("substrate").map(number)}</div>
      </fieldset>
      </Fold>
      </Fold>

      {!advisory && observations}

      {/* On a phone Save stays in reach at the foot of the screen, over the
          form, with a line saying where it saves. The boxes keep clear of it
          when they take focus (barRef above). From lg up it sits at the end. */}
      <div
        ref={barRef}
        className="sticky bottom-0 z-40 -mx-5 border-t border-line bg-ink px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-8 sm:px-8 lg:static lg:mx-0 lg:border-t-0 lg:bg-transparent lg:px-0 lg:pb-0 lg:pt-0"
      >
        {trouble && (
          <Notice tone="error" className="mb-3">
            <p>
              {trouble.kind === "offline"
                ? "This was not saved, because the connection dropped. Your readings are still here."
                : trouble.kind === "stale"
                  ? "This was not saved, because the site was updated while this page was open. Reload the page, then save again. What you typed is offered back after it loads."
                  : "This was not saved, because the site did not answer as it should. Your readings are still here."}
              {trouble.kind !== "stale" && (photoPick || sheetPick) ? " So are the photos." : ""}
            </p>
            {trouble.kind === "server" && trouble.times > 1 && <p className="mt-2">If it keeps happening, reload the page. What you typed is offered back after it loads.</p>}
            {(trouble.kind === "stale" || (trouble.kind === "server" && trouble.times > 1)) && (photoPick || sheetPick) && <p className="mt-2">A photo has to be picked again after a reload.</p>}
            <p className="mt-2 flex flex-wrap gap-3">
              {trouble.kind !== "stale" && (
                <button type="button" className="btn-small hit" onClick={retry}>
                  Try again
                </button>
              )}
              {(trouble.kind === "stale" || (trouble.kind === "server" && trouble.times > 1)) && (
                <button type="button" className="btn-small hit" onClick={() => window.location.reload()}>
                  Reload the page
                </button>
              )}
            </p>
          </Notice>
        )}
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-muted">{status}</p>
          <SubmitButton id="entry-save" className="btn-primary shrink-0" disabled={shrinking > 0}>
            {`Save ${dayOfFlower ? `day ${dayOfFlower}` : "entry"}`}
          </SubmitButton>
        </div>
      </div>
    </form>
    {/* What the video's Remove sends. Outside the entry form, so it is not that form's default button (see VideoField). */}
    <form
      id={REMOVE_VIDEO}
      hidden
      onSubmit={(e) => {
        e.preventDefault();
        void removeVideo.current?.();
      }}
    />
    </>
  );
}

/**
 * A photo already on the day: a small look at it, a link to it, and a box to
 * take it off when the form is saved. The box's value is the photo's address,
 * so it only ever takes off the photo it was ticked beside: a form drawn
 * before a newer photo arrived, or a tick KeepTyped puts back, cannot.
 */
function OnFile({ url, what, remove }: { url: string; what: string; remove: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1">
      <a href={url} target="_blank" rel="noopener" className="flex min-h-[44px] items-center gap-3 text-sm font-semibold text-flare hover:underline">
        {!broken && <img src={url} alt="" width={64} height={64} loading="lazy" onError={() => setBroken(true)} className="h-16 w-16 shrink-0 rounded-md border border-line object-cover" />}
        Open the {what} on this day
      </a>
      <label className="flex min-h-[44px] items-center gap-2 text-sm text-muted">
        <input type="checkbox" name={remove} value={url} className="h-6 w-6 accent-ember" /> Take it off this day
      </label>
    </div>
  );
}

/** What was just picked, before it is sent: a small look at it, its name and its size. */
function Picked({ p }: { p: Preview }) {
  const [broken, setBroken] = useState(false);
  return (
    <p className="mt-2 flex items-center gap-3 text-sm text-bone">
      {/* A HEIC the browser cannot draw shows its name alone. */}
      {!broken && <img src={p.url} alt="" width={64} height={64} onError={() => setBroken(true)} className="h-16 w-16 shrink-0 rounded-md border border-line object-cover" />}
      <span className="min-w-0 break-words">
        {p.name}, {p.size < 1048576 ? `${Math.max(1, Math.round(p.size / 1024))} KB` : `${(p.size / 1048576).toFixed(1)} MB`}. It is sent when you save.
      </span>
    </p>
  );
}

function Stat({ label, value, tone, sub }: { label: string; value: string; tone?: "ok" | "warn"; sub?: string }) {
  return (
    <div className="bg-ink px-4 py-3">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className={`mt-0.5 font-display text-lg font-bold ${tone === "ok" ? "text-ok" : tone === "warn" ? "text-warn" : "text-bone"}`}>{value}</dd>
      {sub && <dd className="text-xs text-muted">{sub}</dd>}
    </div>
  );
}
