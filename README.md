# MI-Gas x Plantsman Management

Named Remote Grow Solutions (RGS) until 2026-11-16, when Jake renamed it. The
new name is in `lib/site.ts` and on every screen a customer reads. The
repository, the vercel.app address, the `RGS_` environment variables and the
`rgs` viewer in the code keep the old initials; renaming a host or a variable
is Kevin's to do, with a redeploy.

The operating system behind Jake's second business: subscription cultivation
management for commercial grows, run remotely. Growers enter every flower
room's data daily, the software compares every reading to the room's own
targets and flags what is outside, the consultant reviews the flagged rooms,
spends an hour on the phone, and a weekly report goes out. Built from his
planning notes of November 2026 (the thread he forwarded to Kevin on
2026-11-04), which set the service model, the dual-factor pricing, the
veg/mom decision, the living calendar and the notes clients keep.

**Status: built and verified locally, not yet attached to a database or a
domain.** It serves from a Vercel preview URL until Kevin attaches storage and
Jake names a host. The public pages are the product's front door; everything
else is behind two passcode doors. Not a pitch: Jake asked for this to exist.

**Sign in locally:** facility `demo`, passcode `grow-demo` (seeded; not a
secret). Consultant passcode in development: `rgs-dev`.

---

## What it does

| Area | Where | What |
| --- | --- | --- |
| Public front door | `/`, `/pricing`, `/calculator` | What the subscription is, the four tiers with the estimator, the irrigation and runoff calculator, the facility requirements, and an inquiry form that lands in the consultant's inbox. |
| Facility sign-in | `/login` | Facility name plus passcode, rate limited. |
| Home | `/f/{slug}` | The facility profile first, on both sides (contact, rooms, lights, irrigation, and the sensor platforms with a link to their live graphs). Then every flower room as a card: the room drawn from its profile, where the run stands, four coloured marks (environment, feed, runoff, tasks), any reading outside its setpoint, the week as a strip of squares and the checklist for today. No counters and no instructions in words; colour and ticks carry the status (Jake, 2026-11-16). A first-week progress strip until the facility has a room, a day of data, a call and an approved report. A grower also gets one quiet line fixed to the bottom of every screen: how many lines are open today, by room. |
| Rooms | `/f/{slug}/rooms`, `/rooms/new`, `/rooms/{id}`, `/rooms/{id}/edit`, `/compare` | The room page, same on both sides, in this order: the room drawn from its profile (`components/RoomVisual.tsx`: walls, benches, plants, fixtures, bench ends coloured by feed zone) beside the room profile in the shape of his weekly sheet (day of flower, genetics, feed EC and pH, lighting, target temp and RH, P1 and P2 timing); **Tasks** (the checklist for today with a tick box on every line, the week as his sheet draws it, and dated one-off items for the room); **Irrigation** (drippers, feeds a day, total volume, P1 and P2 across the lights-on window, every shot with its on and off time and volume, feed against runoff EC, runoff percent, runoff by feed zone, uploaded substrate graphs); **Environment** (temperature, RH, VPD and CO2 against their setpoints, four charts, uploaded climate graphs); a form to upload a sensor export; the dated entries; the run. The rooms list stays plain: room, kind, day of run, lights, last entry. `/compare` overlays up to four rooms on one flower-day axis. |
| Enter data | `/f/{slug}/checkin?room=&day=` | Reached from a room, never from a tab. One entry per room per day: saving again adds to it, and every box already filled shows what is there. Environment, feed EC and pH, then runoff by feed zone (Plant A, Plant B and an optional whole-row read, each EC, pH and mL), substrate, observations and a canopy photo. The applied volume comes from the P1 and P2 schedule on the room, so shot counts are not retyped; the runoff percentage appears while typing. |
| Guide | `/f/{slug}/guide` | How to take a runoff read, by plant (at least two per feed zone, spread out) and by whole row, with a frame for the video demonstration. The video is not recorded yet: `GUIDE.videoUrl` in `lib/site.ts`. |
| Reports | `/f/{slug}/reports`, `/reports/{id}`, `/reports/{id}/edit` | Drafted from the week's data by `lib/report.ts`, edited and approved by the consultant, then visible to the grower. The view adds the quarter's three owner numbers (harvests, grams per square foot, days in flower, each against the prior quarter) and one feed-versus-runoff chart per room with the report's week shaded, computed when the page renders. Prints as a document: paper, ink, charts in their print palette, a running footer. |
| Call notes | `/f/{slug}/notes`, `/notes/new` | Two versions from one call: the internal record (consultant only) and the client summary (theirs to keep). Dated action items become scheduled items under their room. |
| Profile | `/f/{slug}/profile` | Facility onboarding: contact, counts, timezone, ten equipment categories. **Sensor platforms** (`#sensors`): which of Aroya, Growlink, TrolMaster the facility runs, how the consultant sees it, and the address of its live graphs. No password is asked for or stored. **Task list** (`#tasks`): the list every flower room is prompted with; the consultant edits it, the grower reads it. Consultant sets the performance status and can reset the passcode. |
| Consultant | `/admin`, `/admin/facilities/new` | Every facility with its counts, inquiries with a status, and facility creation. |

## The round of 2026-11-16 (Jake's second review)

His email, point by point, and where each landed.

| He asked | What exists |
| --- | --- |
| Remove the four counters on Home | Gone. The profile card carries the sensor platforms in their place. |
| No "needs a look", no "1 of 3, 2 to go"; colour and checklists | Home is cards with coloured marks and ticked lines. The rules engine still decides what is out of range; it is shown as a coloured dot beside the reading. |
| A visual for each flower room, maybe a 3D profile with benches, lights and plants | `components/RoomVisual.tsx`, a projected drawing generated from the profile. It is a schematic: counts are real, positions are even spacing. |
| Full irrigation schedule from dripper size and drippers per plant; P1 and P2 with on and off times | `lib/schedule.ts` and `components/ScheduleView.tsx`. Shot size is never typed. |
| Logins for Aroya, Growlink and TrolMaster so live graphs show under irrigation and environment | **Partly.** The profile records the platform, how the consultant sees it and the address of its live graphs, and every room links out to them. Graphs are drawn in the app from an uploaded export. Vendor logins are not collected and nothing pulls from a vendor yet: see "What is not built". |
| Substrate sensor info should upload as a graph | `lib/sensorcsv.ts` reads a CSV export by its headers; `components/SeriesCharts.tsx` draws it. |
| Prompt the customer for daily and weekly tasks, starting from his sheet | `lib/tasks.ts`: his eleven daily lines with the facility and name details taken out, plus the weekly room profile. A facility can carry its own list. |
| A task list that checks itself when the information is entered | Six of the lines tick from data (photo, observations, dryback, runoff by zone, temperature and RH, assigned items). The rest are ticked by hand. |
| A guide page with a video for runoff reads | `/guide`, written steps live, video frame empty until he records it. |
| A place to enter runoff EC, pH and volume for each feed zone of every room | The entry form, by zone. |
| The customer sees room profiles too | Same room page for both. |
| No "this week" tab; prompts under each room, small alerts at the top or bottom | The calendar and check-in tabs are gone. Dated items sit under their room. The grower's bottom line is the alert. **The calendar tab came back on 2026-11-28; see "The round of 2026-11-28".** |
| Mobile friendly | Checked at 320, 375, 768 and 1440. |
| Host calls in the app with notes generated automatically? | A question, answered in the hand-off note and under "What is not built". Not built. |

Two conflicts this round surfaced. Jake ruled on both the same day; see the next section.

## His answers of 2026-11-16, and what each changed

Kevin forwarded the open-items document and Jake answered five of its questions.

| He said | What changed |
| --- | --- |
| "The client must provide data daily." | Every page that promised three check-ins a week says daily (`lib/site.ts`, `lib/pricing.ts`, the page descriptions). The missed-entry rule followed: a room is flagged the morning after a weekday with no entry (`weekdaysMissed` in `lib/rules.ts`). It used to wait until a room had been quiet for more than three days. |
| "I have 3 service tiers. Remote - once per week call and review. Middle - 3 times per week review. 1 day call. Top tier - daily review and multiple calls per week." | `SERVICE_LEVELS` in `lib/site.ts`. The public page has a section for them, the consultant sets a facility's level on its profile, and the grower sees it on Home and on the profile. They are called levels on screen because "tier" already means facility size on the pricing page. The claim "the same service at every tier" is gone from every page. |
| Video: "record a video with phone and attach it so I can view. It should be associated with a room. They would have a tab that says upload a video for each day when they enter in runoff data" | Built. See "The canopy video" below. |
| TrolMaster: "only trolmaster substrate sensors are not permitted by service as sole substrate sensor provider as they're not reliable. Their environmental sensors are approved." | The requirement now says TrolMaster substrate sensors are not accepted as a room's only substrate sensors, and that TrolMaster environmental sensors are approved. His reason, "not reliable", is left off the public page: it is a statement about a named company, and the rule reads complete without it. |
| "Yes to recording calls." | Recorded here. He did not say which of the two setups in the document he wants, so nothing is built. Kevin's recommendation stands: a recording dropped into the call notes form and written out as a transcript, before any call is hosted in the app. |
| "Try this for Aroya API login", with an email address and a password | Not used and not stored anywhere. Aroya's API takes a key that Aroya support issues, not a sign-in, so there is nowhere in this app for a password to go. The key is still the one thing the live graphs wait on. |

### The canopy video

The grower picks a video on the entry form, on the day they are entering, and
it goes from the phone straight to storage. It never passes through this
app's server, because a request through the server stops near 4 MB and a phone
video runs 30 to 200 MB.

- `lib/video.ts`: the limit (300 MB), the three types (MP4, MOV, WebM) and the
  path a video is stored under: facility, room, day.
- `app/api/video/route.ts` signs a one-hour permission for exactly one path,
  and only for somebody signed in to that facility, for a room of theirs, for
  a day that has happened. Storage enforces the size and the types.
- `components/VideoField.tsx` uploads the moment a file is picked, in parts,
  with a progress bar. The Save button waits while it runs. An upload that
  sends nothing for 45 seconds is called off with a sentence.
- `attachVideo` in `app/f/actions.ts` does not believe the address the
  browser hands back. It asks storage about it with the site's own key, which
  only answers for files in the site's own store, and the file must sit under
  that room and day and be a video. Then it writes the address on the day's
  entry. A day with no entry yet gets one that holds only the video.
- A retake replaces the earlier video and removes it from storage. Removing
  the video removes it from storage too.
- The room page plays it inside the day's entry, and the canopy line on the
  checklist ticks from a video the same as from a photo.

The store is a public one, like the photo's: the file is served from an
address that ends in 24 random characters, to anyone who has the address. A
private store would mean streaming every playback through this app.

**Checked** on a local production build against a stand-in for storage, by a
scripted browser at phone width: 32 checks covering the upload, the progress,
the replace, the removal, the refusals and an outage. **Not checked:** the
real store, at the time. **On 2026-11-27 a public Blob store
(`remotegrowsolutions-uploads`) was attached to the hosting and the site
redeployed.** A two-second test clip was then sent through the live entry form
on the demo facility: it uploaded, attached itself to the room's day, ticked
the canopy line, played on the room page from the store, and came off again
with Remove. It has still not been tried from a real iPhone, which uploads by
a different browser mechanism than the one tested (the storage library picks
it; this app's code is the same either way), and the canopy photo has not
been sent through the live form.

Still open from this round:

- ~~Does daily include Saturday and Sunday?~~ Settled 2026-11-27 by Kevin:
  weekdays, as his sheet has it, until Jake says otherwise.
- ~~Names for the levels, and what a level costs.~~ Closed 2026-11-27 by
  Kevin: Jake confirmed the prices and has not asked for other names.
- **What the level should drive in the app.** Today it is a label. It could
  set how often the consultant index asks for a review.

## The round of 2026-11-28: four things his notes asked for

On 2026-11-27 Jake wrote out how he pictures the consultant side, and had a
planning session over two screen recordings of the app. Checked line by line
against the running app, four things in those notes were missing. Kevin said
to build all four.

| He wrote | Built |
| --- | --- |
| "A tab for uploaded cultivation videos. Have older cultivation videos as you scroll down that you can click and view in order, newest first." | A Videos section on the room page (`components/MediaList.tsx`): the run's canopy videos and photos, newest first, six shown and a link to the rest. A video used to be reachable only inside its day's entry. |
| "Gets logged at end of run and stored in history." | A page per run, `/f/[slug]/rooms/[id]/runs/[run]`: dates, yield, charts, every video and photo, every runoff sheet and every entry. Past runs on the room page link to it; so does "Everything from this run". A finished run used to be one line, and its entries could not be opened. |
| "A tab for runoff ... Enter as a picture from printable sheet." | The entry form takes a photo of the paper runoff sheet (`Checkin.sheetUrl`). It ticks the runoff line for the day and is linked from the entry, the runoff card and the run's page. |
| A facility-wide calendar both sides read (the planning session's "living calendar") | `/f/[slug]/calendar`, a week at a time, with a tab. |

**The calendar reverses a decision, on purpose.** It shipped on 2026-11-04 and
was removed on 2026-11-16 because he said not to "separate timeframe and
room/profile at the tab level". Dated work still sits under its room; the
calendar is a second view of the same events, and nothing is stored twice. If
he wants one of the two gone again, the page and its tab are the whole of it.

**What a sheet photo is and is not.** It counts as the day's runoff on the
checklist, and the tick says "from the sheet photo". It carries no numbers:
the runoff charts, the runoff gauge and the out-of-range flags only read typed
reads, and the form says so. Nobody can tell from the app which zones are on
the photo. Turning the photo into numbers would need a model reading
handwriting, which is the API key this project does not use.

**Photos are made smaller on the phone first** (`components/shrinkImage.ts`).
The form now carries two photos, and the hosting refuses a request over about
4.5 MB whole, typed readings and all. Each is redrawn at 2,200 pixels on its
long edge and saved as JPEG before it is sent. A 5.8 MB test photo went up as
0.72 MB. The canopy photo gets the same treatment, so its old "over 4 MB,
lower the camera's resolution" refusal should now be rare.

**A fault this round found in the sign-in fix of 2026-11-27.** A deployment
with no database address signed the consultant cookie with a key made at
start-up, and a page and a route handler each made their own. The consultant
was signed in on every page and signed out at `/api/video`, so a video would
not upload. The key is one per process now. The live site has a database
address and never used that key.

**Checked** on a local production build against the storage stand-in, in a
scripted browser: 51 checks covering the calendar (add, change, tick here and
see it under the room, past due, remove), the sheet photo (shrunk, stored,
ticks the line, refused when it is not a picture, taken off again), the videos
list (seven days, six shown, newest first, nothing downloading until played),
a run's page while it is on, after it is closed and beside a new run, two
doors that must stay shut, and four screens at phone width as the grower.
Unit tests 49. **Not checked:** any of it on the live site signed in, and
none of it from a real phone.

### A second pass the same day

Kevin asked for the round to be double checked. A line-by-line read of the
commit found these, all fixed:

- **Calendar, "Past due".** It listed every open item dated before the week
  on screen, so looking a week ahead called tomorrow's work late. It now means
  before today. A past flip or harvest is no longer drawn in red in the week's
  list either, the same rule the past-due list already had.
- **Calendar, saving.** An item saved with a date outside the week on screen
  saved and then seemed to vanish. Saving from the calendar now lands on the
  week the item is in.
- **Calendar, archived rooms.** A run left active in an archived room no
  longer draws its "day 28" line.
- **Run history.** The run's page read entries from the flip to 14 days past
  the harvest date. A harvest written down late and dated further back lost
  the entries in between. It reads by the run's id now (`checkinsForRun`),
  and by date only for entries from before entries carried a run id.
- **Two photos, one request.** Each photo was held to 4 MB, but the canopy
  photo and the sheet photo ride in the same request, and the hosting refuses
  the whole request, typed readings included, over about 4.5 MB. Only two
  photos the phone could not make smaller would reach that. The form now
  holds the second one back with a sentence and says to save twice.
- **Retakes were kept for good.** A second canopy photo or sheet photo on a
  day replaced the address on the entry and left the old file in storage. The
  old file is removed now, after the entry is saved.
- **A see-through PNG came out black** when it was made smaller. It is drawn
  on white first.
- With no photo store attached, a hand-made request carrying only a file
  made an entry that held nothing. It is refused as empty now.

The first version of the two-photo check had a fault of its own, caught by
the walk: with both photos picked back to back, the first to finish measured
the other at its camera size and threw itself out. The last of the two to
finish judges the pair.

Checked: 56 in the scripted browser (the 51, plus the week a save lands on,
looking ahead, a sheet retake, a canopy retake, the two-photo limit, and a
harvest dated 18 days back), 19 on the consultant sign-in, 49 unit tests.
**Still not checked:** any of it on the live site signed in, or from a real
phone.

### Checked on the live site, signed in (2026-11-28)

Kevin signed in and the round was walked on the live demo facility as
consultant: the Calendar tab (an item added for the following week landed on
that week, tomorrow's item was not listed as past due, the item was removed),
the Videos section, the run pages, a runoff sheet photo (5.8 MB made 0.71 MB
in the browser, stored, linked from the entry and the runoff card, then taken
off again) and a two-second test video through `/api/video`, which is the
route the cookie change of the day before touched. Everything added was
removed and the demo was left as it was found. **Still not checked:** a real
phone, and the grower's sign-in on the live site.

It showed one thing about the demo itself: its finished runs had no entries,
so the one screen that exists to show a run's history opened to "nothing was
entered". The demo's finished Gelato 41 run on Flower 01 now carries an entry
for every weekday of its 64 days, with runoff EC climbing from day 35 as its
closing note says. Its note also repeated the yield that every screen prints
beside it. The live demo picks this up when "Rebuild the demo facility" is
pressed, which replaces whatever has been typed into the demo. The demo still
has no videos, photos or sheet photos in it; those need real files.

Giving the demo a finished run with entries showed one more thing, on the
room page: "Entries by date" listed the room's latest entries whatever run
they came from, so the flower day ran 35, 34, 33 and then 64, 63, with nothing
to say an earlier run had begun, and "Showing the latest 40 of 61" linked to
a run with 15. Any real room would have done the same after its second run.
The list is this run's now. Entries that carry an earlier finished run's id
are left to that run's page, with a line saying so; entries with no run id (a
veg day, a day between runs) stay, since no run page would show them. The two
notes in the demo's finished run were also pinned to flower days 36 and 43,
which fall on a weekend, and so are never written, when the demo is loaded on
some days of the week. They go on the first entry at or after those days.
Checked: 57 and 14 in the scripted browser, 49 unit tests.

## The Aroya reference (2026-11-16, later the same day)

Jake: Aroya's customer interface is the reference for presenting a profile
simply, "without having to start from scratch or reinvent the wheel". Their
app is behind a login, so what was read is what they publish: the dashboard
and the run blueprint shown on aroya.io. Three things were taken from it.

- **A row of rings for the room.** `components/Gauge.tsx`, at the top of the
  room page: temperature, RH, VPD, CO2, substrate water content and EC, runoff
  EC and runoff percent. Theirs colour each reading; ours colour the status,
  green inside the room's setpoint and amber outside, with the setpoint band
  drawn on the ring.
- **Every room as one table.** The Rooms tab is one row a room and one column
  a reading, with a status at the end, as on their dashboard. A value outside
  its setpoint is amber. Runoff percent and genetics stay off it, by his note
  of 2026-11-04.
- **The run as a strip.** Weeks of flower across the top of the room page,
  the current one lit.

What stays different, and he said so himself: this is direct management, so
runoff, the task list and the consultant's read sit beside the readings.
VPD and CO2 now raise a flag against their setpoints like every other
reading (`lib/rules.ts`), so the table and the status never disagree.

## The room drawing, second version (2026-11-16)

Kevin asked for the 3D drawings to be improved. `components/RoomVisual.tsx`
is now a cutaway: benches on legs with a shadow under them, a two-row canopy
on each, bar fixtures hung from rails with light falling on the canopy, a
drip line down every bench in its feed zone's colour. Two things in it are
new data. The plants are sized and coloured by the day of flower, so day 10
and day 52 look different. The lights follow the lighting schedule: outside
the lights-on window the room is drawn dark and the caption says so. The wall
units and the door are decoration. It is still a fixed view, not a model that
turns.

## Review of 2026-11-16, and what it changed

Kevin asked for all of the day's work to be double checked. A second,
read-only session reviewed the whole diff and a scripted browser walked a new,
empty facility through every screen and action on a production build. No
authorization hole and no leak of a stored key was found. These were, and each
is fixed and held by a test in `lib/__tests__/review.test.ts` or by the walk:

- **A later partial entry hid an earlier flag.** The rules judged the newest
  entry alone, and entries are now filled in over a day. Saving Saturday's
  temperature removed Friday's runoff EC flag. Rules, the home marks, the
  gauges and the rooms table now all read reading by reading, from the newest
  entry that carries it, inside a week.
- **A reading could not be removed.** The form is prefilled, and a cleared box
  was read as "keep". A cleared box now removes the reading, and clearing
  everything removes the day's entry. The exception: a form drawn before
  somebody else's save is out of date, and it only ever adds (`seen` in
  `saveCheckin`).
- **A gap in a sensor export drew as zero**, and a decimal comma lost its
  comma. `cellNumber` in `lib/sensorcsv.ts`.
- **One export with substrate and climate columns** was filed whole under
  substrate. It is stored as two series now, so each sits under its own
  heading and ticks its own line.
- **A schedule typed without "lights on" was dropped in silence.** It is
  refused with a sentence.
- **The "assigned" line rewrote past days**, an old item ticked by mistake
  vanished, two saves at the same instant made two entries, a double press on
  a tick could error, the Aroya key check could write back a stale copy of
  the facility, an oversized photo lost the typed entry, the drawing's caption
  under-counted feed zones, and the demo's ids moved with the calendar.

Left as they are, knowingly: every facility write is still a whole-document
read then write, so two people saving the same facility in the same second
can lose one change; and a facility's sensor platforms are matched to their
keys by position.

## Nothing here is rented

| Usually rented | Here |
| --- | --- |
| A scheduling or forms SaaS | Plain forms posting to server actions; they work with JavaScript off. |
| A database host | Neon on the Vercel project (free tier, part of the hosting). In development, PGlite: Postgres compiled to WebAssembly, in-process, persisted to `.data/`. Same SQL both places. |
| A charting library | `components/LineChart.tsx`: server-rendered SVG with axes, a target band, a dashed ceiling, up to four series and alert dots, every colour a CSS variable so the same markup prints as ink on paper. The arithmetic is `lib/chart.ts`, tested. |
| Hosted fonts | Archivo and Inter self-hosted at build time through `next/font`. |
| A model API for drafting reports | None, by Kevin's standing rule (no API key). `lib/report.ts` drafts from the readings in plain sentences; a model on top of that is a later layer. |

Runtime dependencies: `next`, `react`, `react-dom`, `pg`, `@vercel/blob`.

## How to run it

```bash
npm install
npm run seed      # demo facility into .data/ (run with the server stopped)
npm run dev       # http://localhost:4520
```

`npm test` runs the pure logic (irrigation, pricing, rules, dates, the report
drafter). `npm run typecheck`, `npm run build`, `npm start` (port 4521).

To audit the gated screens on a production build, start it with the two
local-only variables and hand the auditor the consultant cookie:

```bash
RGS_ADMIN_PASSCODE=rgs-dev RGS_DATA_DIR=.data/rgs npm start
```

The cookie value is `sha256("rgs-admin-v1:" + passcode)` in hex, passed as
`--cookie rgs_admin=<hex>` to `glaze/scripts/audit.mjs` in the glazedweb repo.

## Demo mode

A deployment with no database attached is a demo. On every cold start it
seeds the demo facility from `lib/demo.ts` (the same seed `npm run seed`
writes locally) and the grower door opens on `demo` / `grow-demo`. If no
consultant passcode is set either, the consultant door opens on `rgs-demo`;
a set passcode is honoured. Both sign-in pages say what applies. Nothing
behind either door is real and it resets on its own. Attaching a database
ends demo mode: the seed stops, and the consultant door closes until
`RGS_ADMIN_PASSCODE` is set.

With a real database, the consultant home has a "Load the demo facility"
button that writes the same sample facility into the store, so the demo can
be shown from the real link and deleted afterwards like any facility.

## Environment

See `.env.example`. Three values, all set by Kevin in the Vercel dashboard:

| Variable | Unset means |
| --- | --- |
| `RGS_ADMIN_PASSCODE` | The consultant side is **closed** in production. Development falls back to `rgs-dev`. **Make it long.** Four characters is accepted, and four digits is ten thousand guesses: the sign-in page allows five wrong tries per address every ten minutes and thirty an hour overall, counted in memory, which slows a sweep and does not stop one. |
| `RGS_SECRET_KEY` | Optional. Seals stored vendor API keys (`lib/secret.ts`) and signs the consultant's sign-in cookie (`lib/auth.ts`). Unset, the cookie is signed with the database address and vendor keys are sealed with the consultant passcode, so set this before a real vendor key is stored. Setting or changing it signs the consultant out once. |
| `DATABASE_URL` (or any `*_DATABASE_URL`) | Production runs on an in-memory embedded Postgres and every consultant screen says so. Nothing survives a restart. |
| `BLOB_READ_WRITE_TOKEN` | The check-in form says photos are not switched on and saves without one. |
| `RGS_DATA_DIR` (local only) | Lets `npm start` on the laptop open the seeded on-disk store instead of memory, which is how the gated screens get audited on a production build. Never set on a deployment. |

## Where things live

- **Facts about the service** in `lib/site.ts`: copy, the included list, the
  advisory table, the requirements, the check-in fields, the equipment
  categories. Pricing in `lib/pricing.ts`. One edit each.
- **The records** in `lib/types.ts`. The store (`lib/store.ts`) keeps each
  one as a jsonb document beside the columns a range query needs; the types
  are the schema. Adding a field is editing the type.
- **The rules** in `lib/rules.ts`: what makes the exceptions list. Every
  comparison is to the room's own targets. No universal threshold exists.
- **The report drafter** in `lib/report.ts`.
- **The doors** in `lib/auth.ts`: anchor's workroom shape (passcode, hashed
  cookie, closed when unset), one for the consultant and one per facility.

## Decisions, with reasons

- **One route tree for both viewers.** `/f/{slug}` opens for the facility's
  cookie or the consultant's; the page decides what to show. Half the screens
  of a separate `/admin/f/...` tree, and the grower and the consultant look at
  the same numbers.
- **Targets live on the room, not in a config.** A runoff number that is right
  for coco at day 20 is wrong for rockwool at day 50. The consultant edits
  targets on the weekly call; the rules follow.
- **Veg, mother and clone rooms exist but have no missing-submission rule.**
  Jake's decision: advisory, not active management. They take check-ins when
  the grower has something to report.
- **Action items are text lines, parsed.** "grower: verify emitter rates by
  2026-11-08" is faster to type on a call than a form with three boxes, and
  it round-trips through the edit screen unchanged.
- **The report draft never reaches the grower.** `status: "draft"` is
  consultant-only. Approval is a button, and un-approval is one too.
- **Photos go to Blob, not the database.** Three a week per room at 400KB
  would fill a free Postgres in a season. Blob rides on the hosting.
- **Dates are "YYYY-MM-DD" in the facility's timezone.** A room flipped on
  the 14th was flipped on the 14th. Moments (a save) are epoch ms.
- **No email yet.** Inquiries land in `/admin` and the server log. Which
  mailbox sends, and whether reports go out by mail, are Jake's calls.

## Open with Jake

- `SITE.email` is a PLACEHOLDER. Which mailbox receives inquiries.
- The host. `rgs.glazedweb.com` until he names one.
- The tier prices are his starting numbers, flagged as unvalidated in his own
  notes. The profile page shows the tier each facility lands in.
- Onboarding fee for complex facilities, and the three-month minimum: both
  are stated as policy on `/pricing` with no number for the fee.
- A real API key from each vendor a customer runs. All three issue them
  (re-checked 2026-11-16; `lib/vendors.ts` has the sources). An earlier
  version of this file said no public Aroya API was found. That was wrong:
  Aroya publishes one, with the key issued by its customer support. Until a
  facility's key is on file and the pull is finished against it, graphs come
  from an uploaded export and a link out to the live platform.
- The runoff video for `/guide`, and whether the written steps match what he
  shows in it. The steps between his rules are the ordinary method and are a
  draft until he has read them.
- Billing. His notes assume Stripe subscriptions; Stripe's restricted list
  covers cultivation education, and this is cultivation management. Settle
  the processor before designing the billing layer. Nothing here takes money.
- Whether the public pages should carry an `og:image` and structured data
  (they are a front door, not a pitch).

## What is not built

- **Pulling readings from a vendor.** A facility's API key can be stored (sealed, `lib/secret.ts`) and an Aroya key can be checked against Aroya, which answers whether it works and which rooms it sees. The readings themselves are not pulled yet for any vendor: Aroya's published schema does not describe what its chart endpoint returns, and Growlink and TrolMaster give their reference to key holders. That step is written against the first real key, never a guess. Until then a graph comes from an uploaded export, and "live" is a link to the vendor's own dashboard.
- **Vendor usernames and passwords.** Never asked for. No vendor offers a way for another app to sign in with them; an API key is what each one issues instead.
- **Video upload from a real phone.** The upload is on since 2026-11-27 (see "The canopy video") and was tried on the live site from a desktop browser. A real iPhone has not sent one yet.
- **Calls hosted in the app with notes written automatically.** Possible, and a project of its own: a calling provider for the room and the recording, a transcription service, a model to turn the transcript into notes (which needs an API key, against Kevin's standing rule), and recorded consent from everyone on the call. Today the consultant holds the call wherever he likes and writes the note.
- **True 3D.** The room drawing is a fixed projected view. It does not rotate and it is not measured from the room.
- Transcription of calls. The consultant writes the note.
- Model-drafted prose. See the rule above.
- Billing and the subscription agreement.
- Per-user accounts inside a facility. One passcode per facility, told by phone.

## Checklist (glaze/launch.md)

Verified 2026-11-04 on a production build (`next start`) at 127.0.0.1:4521
with the house harnesses and the consultant cookie set. The first production
pass was not what it claimed: with no passcode in the environment the gate
closed, and with no `RGS_DATA_DIR` the store was in memory, so every gated
route audited as the sign-in page or a 404. The server was restarted with
both set and every gated route re-run; the record below is from that run.

- [x] Zero accessibility violations at 390 and 1440 on 21 routes (plus a deliberate 404 probe). Findings fixed at the class and re-run: a `/70` opacity on the estimator's tier label, sideways-scrolling tables without keyboard focus (every table), and a grid column on the room page that let the reading table push the page to 780px on a phone.
- [x] Independent review (a second session, read-only) on 2026-11-04 found eleven issues; all fixed: two open redirects (`next` on the consultant login, `back` on the calendar toggle); past-due events linking to an edit form that could not find them; flips and harvests counting as overdue tasks; the overdue summary naming the newest task as the oldest; "latest reading" chosen by submit time rather than reading day, so a back-filled entry drove the rules; facility passcodes hashed with a single SHA-256 (now scrypt); check-in photos stored with the browser's content type at guessable URLs; facility creation not validating the timezone; the public inquiry form with no rate limit; archived rooms dropped from an event on edit.
- [x] Zero console errors, zero 4xx on every route except the 404 probe.
- [ ] `grep -rn PLACEHOLDER`: `SITE.email`, and `GUIDE.videoUrl` with the guide's written steps, listed above.
- [x] Every form submitted in a real browser: inquiry, both logins, room profile, check-in (with the live runoff figure matching the server's), calendar add and toggle, report draft and approve, call write-up with a dated action landing on the calendar, facility creation, passcode reset.
- [ ] Remote data source verified on the deployment: needs the Neon database attached first.
- [x] Checked at 320, 390, 768 and 1440: no horizontal overflow on 13 routes at 320 and 768, 22 at 390 and 1440.
- [x] Reduced motion: nothing animates except the credit's hover.
- [x] JavaScript off: every form is a plain `<form action>` posting to a server action; the estimator and calculator degrade to their server-rendered defaults.
- [x] A real 404 in the site's own design.
- [x] Keyboard: focus visible everywhere, skip link first in tab order.
- [x] LCP, CLS and the JavaScript budget, measured with `perf-check.mjs` on the throttled mobile profile: LCP 772 to 984 ms, CLS under 0.02, JavaScript 141 KB on the public routes and 145 KB on the gated ones, every route inside the 150 KB budget.
- [x] Every route has its own title; the public three have their own descriptions.
- [ ] `og:image`: none. Open with Jake.
- [x] Canonical and sitemap point at `rgs.glazedweb.com`; `robots.ts` disallows the gated trees; vercel.app hosts are `noindex` by header.
- [x] Favicon: the MI Gas mark (`app/icon.svg`, `app/apple-icon.png`), since RGS is his.
- [x] HTTPS on Vercel by default.
- [x] `npm audit --omit=dev` reviewed 2026-11-04: four "high" entries, all one advisory (zod memory exhaustion on oversized collections, GHSA-mrhx-c7xc-m3w5) reached only through `@vercel/blob`'s OIDC config dependency. This app never hands user input to zod and never uses the OIDC path; the only fix npm offers is a downgrade of the Blob SDK. Left as is, re-check when `@vercel/blob` moves past it.
- [x] No secret in the repo.
- [x] Studio credit placed, plate ground computed from `#060403` with `plate.mjs`.
- [ ] Jake told the credit is there.
- [x] This README.
- [x] Charts and the print view (2026-11-04, second build day): the chart arithmetic has 18 tests across both suites; the overview, room, report, compare and consultant pages audited clean at 320, 390, 768 and 1440 on the dev server; the report rendered under print-media emulation with Playwright and looked at (`scratchpad/print-shot.mjs` pattern: `page.emulateMedia({ media: "print" })`, screenshot and PDF), which is how the sheet's own dark background was caught.

## Going live, in order

1. Kevin: Vercel > Storage > Create Database > Neon on the `rgs` project. The
   store finds the injected variable by suffix.
2. Kevin: set `RGS_ADMIN_PASSCODE`. Sign in at `/admin/login`.
3. ~~Kevin: Vercel > Storage > Create Blob store, for photos.~~ Done 2026-11-27: `remotegrowsolutions-uploads`, public, for photos and video.
4. Create Jake's first facility at `/admin/facilities/new`; tell the grower the
   sign-in name and passcode by phone.
5. Jake: name the host. Attach the domain, then update `SITE.url`.
6. Exercise one full week on the deployment: five weekdays of entries in every room, a call written
   up, a report drafted and approved, before any paying facility.
