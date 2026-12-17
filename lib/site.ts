/**
 * Every fact about the service, in one place. The product pages, the client
 * screens and the consultant screens all read from here, so the day Jake
 * changes a word it changes everywhere.
 *
 * Sources: his planning notes of November 2026 (the service model, the
 * pricing, the veg/mom decision, the calendar and the notes clients keep),
 * and the MI Gas build for the brand. Anything he has not said yet is marked
 * PLACEHOLDER and listed in the README.
 */

/**
 * THE NAME. "MI-Gas Mgmt" since 2026-12-17: Jake asked, through Kevin, for
 * "mi-gasmgmt". It was Remote Grow Solutions (RGS) from its first build on
 * 2026-11-04 and MI-Gas x Plantsman Management from 2026-11-16. The address
 * moved with it, and remotegrowsolutions.vercel.app forwards to it. The
 * repository, the RGS_ environment variables and the "rgs" viewer in the code
 * keep the old initials: none of them is read by a customer.
 */
export const SITE = {
  name: "MI-Gas Mgmt",
  short: "MI-Gas Mgmt",
  tagline: "Weekly cultivation management for commercial grows, run remotely",
  url: "https://mi-gasmgmt.vercel.app",
  /** PLACEHOLDER: the mailbox that receives inquiries. */
  email: "PLACEHOLDER@mi-gas.net",
  owner: "Jake",
  parent: { name: "MI Gas", url: "https://mi-gas.net" },
  /** The facility's default clock until onboarding sets one. */
  timezone: "America/Detroit",
} as const;

/**
 * The picture a pasted link shows, app/opengraph-image.png, drawn from the app
 * by scripts/og-card.mjs. The layout and the home page pick the file up on
 * their own. A page with its own openGraph block outside the home page drops
 * it, so /pricing and /calculator name it.
 */
export const OG_IMAGE = { url: "/opengraph-image.png", width: 1200, height: 630, alt: "MI-Gas Mgmt: your flower rooms, reviewed every week." };

export const INCLUDED = [
  {
    name: "Daily data from every room",
    // Nothing is pulled from a sensor platform yet (README, "What is not built"),
    // so this says what happens today: an uploaded export and a link out.
    body: "Your team enters each flower room's environment, feed and runoff by feed zone every day, with a short canopy video. It takes a few minutes a room on a phone. Upload your sensor platform's export and the room page draws it as graphs, with a link to the platform's own live graphs.",
  },
  {
    name: "Scheduled calls",
    body: "A call every week at every level, and more of them at the top one: last week's actions, the flagged rooms, what is coming, your questions, and who does what by when.",
  },
  {
    name: "A weekly written report",
    body: "Week behind and week ahead, drafted from your own numbers and approved by your consultant before it reaches you. One or two pages.",
  },
  {
    name: "A checklist under every room",
    body: "The daily and weekly list for each flower room, ticked as the data comes in, with transplants, defoliations and harvests scheduled beside it.",
  },
  {
    name: "Exceptions, not noise",
    body: "The dashboard shows the rooms outside their own targets and the submissions that did not arrive. On-target rooms stay quiet.",
  },
  {
    name: "Call notes you keep",
    body: "Every call produces a written summary with recommendations and action items. You keep those for good, subscription or not.",
  },
] as const;

/**
 * THE THREE LEVELS. Jake, 2026-11-16: "I have 3 service tiers. Remote - once
 * per week call and review. Middle - 3 times per week review. 1 day call. Top
 * tier - daily review and multiple calls per week." And, at every level: "The
 * client must provide data daily."
 *
 * They are called levels on screen because "tier" already means facility size
 * on the pricing page, and one word for two things is how a customer ends up
 * quoted the wrong one.
 *
 * The names stay Remote, Middle and Top, and the prices stay as the pricing
 * page has them, by facility size. Kevin, 2026-11-27: Jake confirmed the
 * prices and has said nothing about the names, so neither is an open
 * question any more. No page claims a separate price for a level.
 */
export const SERVICE_LEVELS = [
  { id: "remote", name: "Remote", reviews: "Your rooms are reviewed once a week.", calls: "One call a week." },
  { id: "middle", name: "Middle", reviews: "Your rooms are reviewed three times a week.", calls: "One call a week." },
  { id: "top", name: "Top", reviews: "Your rooms are reviewed every day.", calls: "Several calls a week." },
] as const;
export type ServiceLevelId = (typeof SERVICE_LEVELS)[number]["id"];
export const levelOf = (id: string | undefined) => SERVICE_LEVELS.find((l) => l.id === id);

export const ADVISORY = {
  title: "Full-cycle advisory, included",
  body: "Flowering gets active weekly management. Propagation, mother plants and veg get advisory oversight at no additional cost: rooting consistency, mother health and replacement schedules, growth rates and uniformity, transplant readiness and the hand-off into flower. Plants entering flower set the ceiling on what flower management can do, so we watch the whole facility and manage the rooms that pay.",
  rows: [
    ["Initial assessment and onboarding", "Included", "Included"],
    ["Equipment and operating profile", "Included", "Included"],
    ["Sensor monitoring and analysis", "Active", "Advisory review"],
    ["Irrigation and environmental recommendations", "Weekly", "As needed"],
    ["Crop scheduling", "Active", "Advisory"],
    ["Plant health and development", "Active", "Advisory"],
    ["Performance tracking", "Comprehensive", "Key metrics"],
    ["Weekly consultation", "Primary focus", "As needed"],
    ["Weekly written report", "Comprehensive", "Relevant observations"],
    ["Daily execution", "Your team", "Your team"],
  ],
} as const;

export const WEEK = [
  { who: "Grower", what: "Enters every room's readings each day, and uploads the sensor platform's export when there is one." },
  { who: "Software", what: "Calculates runoff and daily volume, compares every reading to the room's own targets, flags what is outside and what did not arrive." },
  { who: "Consultant", what: "Reviews the flagged rooms and the trends, not every number. Once a week, three times a week or daily, by level." },
  { who: "Both", what: "On the phone: decisions, coaching, action items with owners and dates." },
  { who: "Software, then consultant", what: "The weekly report is drafted from the data and the call, read, edited and approved before it goes out." },
] as const;

export const REQUIREMENTS = [
  "Continuous temperature and RH monitoring in every independently controlled flower room.",
  "Substrate water content and EC sensors with representative placement: Aroya, Pinnacle, Growlink or equivalent. TrolMaster substrate sensors are not accepted as a room's only substrate sensors. TrolMaster environmental sensors are approved.",
  "Measurable irrigation delivery and runoff volume, and a consistent EC and pH procedure.",
  "A named person responsible for the daily entries.",
  "Reliable internet in the facility and the ability to share historical sensor data.",
] as const;

export const READINESS: Record<"qualified" | "conditional" | "restricted", { name: string; body: string }> = {
  qualified: {
    name: "Performance qualified",
    body: "Upstream practices meet the documented standard. Full optimization and normal targets apply.",
  },
  conditional: {
    name: "Conditional",
    body: "Identified upstream deficiencies could affect outcomes. A corrective plan and a timeline are set.",
  },
  restricted: {
    name: "Performance restricted",
    body: "Significant unresolved upstream problems prevent reliable forecasting. Consulting continues inside the agreed scope and affected targets are qualified.",
  },
};

/** Facility-level onboarding, one text block per category. */
export const EQUIPMENT_CATEGORIES = [
  { id: "lighting", name: "Lighting", hint: "Brand, model, wattage, fixtures per room, controller." },
  { id: "hvac", name: "HVAC", hint: "Brand, model, cooling capacity, units per room, heating." },
  { id: "dehu", name: "Dehumidification", hint: "Brand, model, rated capacity, units per room." },
  { id: "irrigation", name: "Irrigation", hint: "Controller, zones, pumps, emitters per plant, emitter flow rate." },
  { id: "substrate", name: "Substrate", hint: "Brand, type, container volume, plants per light." },
  { id: "nutrients", name: "Nutrients", hint: "Brand, product line, stock concentrations, mixing and dosing equipment." },
  { id: "sensors", name: "Sensors", hint: "Platform, sensor types, count, how the consultant gets access." },
  { id: "water", name: "Water", hint: "Source, treatment, starting EC and pH." },
  { id: "cultivation", name: "Cultivation", hint: "Genetics, plant density, veg and flower durations, harvest schedule." },
  { id: "operations", name: "Operations", hint: "Head grower, staffing, production targets, historical performance." },
] as const;

export const SUBSTRATES = ["Coco", "Rockwool", "Rockwool + coco", "Peat blend", "Soil / living soil", "Other"] as const;
export const SENSOR_PLATFORMS = ["Aroya", "Pinnacle", "Growlink", "Other substrate sensors", "None yet"] as const;

/**
 * The platforms a facility can record for live graphs, and the ways RGS can
 * be given sight of them. Jake named Aroya, Growlink and TrolMaster
 * (2026-11-16). There is no password field anywhere: see saveSensors().
 */
export const LIVE_PLATFORMS = ["Aroya", "Growlink", "TrolMaster", "Pinnacle", "Other"] as const;
export const ACCESS_OPTIONS = ["Viewer invite sent to the consultant", "API key requested from the vendor", "Exports uploaded by hand", "Not set up yet"] as const;

/**
 * The runoff guide. PLACEHOLDER: the video has not been recorded. Put an
 * .mp4 or .webm in /public (or a full https address) here and the guide page
 * plays it; while this is empty the page shows the written steps and an
 * empty frame that says so.
 */
export const GUIDE = { videoUrl: "", minPlantsPerZone: 2 } as const;
export const US_STATES = ["Michigan", "Other"] as const;

/**
 * The check-in fields, in the order the grower fills them. The room profile
 * supplies emitters, flow rate and container size, so the form asks only what
 * changes between visits. Sensor-fed values are optional and marked.
 *
 * `places` is how many decimal places a reading keeps: one more than a meter
 * usually shows, so 78.25 °F or a feed EC of 2.345 is taken as typed. The
 * server rounds to it. Shots per day is a count and keeps none. There is no
 * step: the boxes take text (lib/entry.ts says why), and a step on a number
 * box refused 78.25 before it was sent.
 */
export type FieldDef = {
  id: string;
  label: string;
  unit?: string;
  places: number;
  min: number;
  max: number;
  sensor?: boolean;
  group: "environment" | "irrigation" | "runoff" | "substrate";
};

export const CHECKIN_FIELDS: readonly FieldDef[] = [
  { id: "tempF", label: "Temperature", unit: "°F", places: 2, min: 40, max: 120, group: "environment" },
  { id: "rh", label: "Relative humidity", unit: "%", places: 2, min: 0, max: 100, group: "environment" },
  { id: "ppfd", label: "PPFD", unit: "µmol/m²/s", places: 1, min: 0, max: 3000, group: "environment" },
  { id: "co2", label: "CO₂", unit: "ppm", places: 1, min: 0, max: 5000, group: "environment", sensor: true },
  { id: "feedEc", label: "Feed EC", unit: "mS/cm", places: 3, min: 0, max: 20, group: "irrigation" },
  { id: "feedPh", label: "Feed pH", places: 3, min: 0, max: 14, group: "irrigation" },
  { id: "shotMin", label: "Shot duration", unit: "min", places: 2, min: 0, max: 120, group: "irrigation" },
  { id: "shotsPerDay", label: "Shots per day", places: 0, min: 0, max: 60, group: "irrigation" },
  { id: "runoffEc", label: "Runoff EC", unit: "mS/cm", places: 3, min: 0, max: 30, group: "runoff" },
  { id: "runoffPh", label: "Runoff pH", places: 3, min: 0, max: 14, group: "runoff" },
  { id: "runoffMl", label: "Daily runoff", unit: "mL per plant", places: 1, min: 0, max: 50000, group: "runoff" },
  { id: "substrateWc", label: "Substrate water content", unit: "%", places: 2, min: 0, max: 100, group: "substrate", sensor: true },
  { id: "substrateEc", label: "Substrate EC", unit: "mS/cm", places: 3, min: 0, max: 30, group: "substrate", sensor: true },
  { id: "dryback", label: "Dryback", unit: "%", places: 2, min: 0, max: 100, group: "substrate", sensor: true },
] as const;

export const GROUPS: Record<FieldDef["group"], string> = {
  environment: "Environment",
  irrigation: "Irrigation",
  runoff: "Runoff",
  substrate: "Substrate (from your sensors)",
};

export const DEFAULT_TARGETS = {
  tempF: [76, 82] as [number, number],
  rh: [55, 65] as [number, number],
  runoffPct: [10, 20] as [number, number],
};

/**
 * The room's setpoints as the room form draws them and saveRoom reads them.
 * A setpoint takes the bounds of the reading it is compared with
 * (CHECKIN_FIELDS), so a target can never sit where no reading could: an RH
 * high of 650 typed for 65 used to save and turn every RH flag off. VPD and
 * runoff percent are worked out from other readings and carry their own.
 *
 * `step` is the precision a setpoint is set to (feed EC 2.25, PPFD 875), the
 * same as the entry form's for that reading. A pair is a low and a high; the
 * ceiling is one number. `required` pairs always have a target.
 */
export type TargetDef = {
  key: "tempF" | "rh" | "vpd" | "co2" | "runoffPct" | "ppfd" | "feedEc" | "runoffEcMax";
  /** As the form labels it. */
  label: string;
  /** As a sentence names it, mid-sentence: "Give feed EC both a low and a high". */
  name: string;
  /** As a list of changes starts a line: "Runoff EC ceiling 5 mS/cm (was 4)". */
  short: string;
  unit: string;
  step: string;
  min: number;
  max: number;
  /** Box names: a pair has two, the ceiling one. */
  boxes: [string, string] | [string];
  required?: boolean;
};

const bound = (id: string) => {
  const f = CHECKIN_FIELDS.find((x) => x.id === id)!;
  return { min: f.min ?? 0, max: f.max ?? 100000 };
};

export const TARGET_FIELDS: readonly TargetDef[] = [
  { key: "tempF", label: "Temperature, °F", name: "temperature", short: "Temperature", unit: "°F", step: "0.1", ...bound("tempF"), boxes: ["tempLo", "tempHi"], required: true },
  { key: "rh", label: "RH, %", name: "RH", short: "RH", unit: "%", step: "0.1", ...bound("rh"), boxes: ["rhLo", "rhHi"], required: true },
  { key: "vpd", label: "VPD, kPa (optional)", name: "VPD", short: "VPD", unit: "kPa", step: "0.01", min: 0, max: 4, boxes: ["vpdLo", "vpdHi"] },
  { key: "co2", label: "CO₂, ppm (optional)", name: "CO₂", short: "CO₂", unit: "ppm", step: "1", ...bound("co2"), boxes: ["co2Lo", "co2Hi"] },
  { key: "runoffPct", label: "Runoff, % of daily volume", name: "runoff", short: "Runoff", unit: "%", step: "0.1", min: 0, max: 100, boxes: ["runoffLo", "runoffHi"], required: true },
  { key: "ppfd", label: "PPFD (optional)", name: "PPFD", short: "PPFD", unit: "µmol/m²/s", step: "1", ...bound("ppfd"), boxes: ["ppfdLo", "ppfdHi"] },
  { key: "feedEc", label: "Feed EC (optional)", name: "feed EC", short: "Feed EC", unit: "mS/cm", step: "0.01", ...bound("feedEc"), boxes: ["feedEcLo", "feedEcHi"] },
  { key: "runoffEcMax", label: "Runoff EC ceiling (optional)", name: "the runoff EC ceiling", short: "Runoff EC ceiling", unit: "mS/cm", step: "0.01", ...bound("runoffEc"), boxes: ["runoffEcMax"] },
];

export const NAV = [
  { href: "/#included", label: "What you get" },
  { href: "/pricing", label: "Pricing" },
  { href: "/calculator", label: "Calculator" },
  { href: "/#requirements", label: "Requirements" },
] as const;
