/**
 * The timezone choices for a facility (the profile, and the new-facility
 * form). A facility's timezone decides which day an entry belongs to. It was
 * a text box, and a typo such as "Eastern" was refused with everything else
 * typed on the form. It is a list now, so a refusal cannot happen there.
 *
 * The zones a grow in the United States or Canada is likely to be in come
 * first, in words, east to west, with Michigan's two zones named: most of the
 * state is Detroit, and four Upper Peninsula counties on the Wisconsin line
 * are Menominee. Every other zone the server knows follows, by region. A
 * stored zone the list does not hold (an old alias such as US/Eastern, typed
 * in before the list existed) is offered first and stays chosen, so a save
 * that does not touch the box never changes the facility's clock.
 *
 * The server still checks the zone (saveProfile, createFacility): a form can
 * be posted without this list.
 */

export type ZoneChoice = { value: string; label: string };
export type ZoneGroup = { label: string; zones: ZoneChoice[] };

// Short labels: the zone a facility is in should read whole when the list is
// closed, and the box has 178 px for its text at 320 and 185 at 1024. The
// widest here, "Central, Menominee, MI", measures 169 px in the box's face.
// Arizona, Saskatchewan and Puerto Rico do not change their clocks, and the
// zone itself carries that, so the label does not need to.
export const COMMON_ZONES: readonly ZoneChoice[] = [
  { value: "America/Detroit", label: "Eastern, Michigan" },
  { value: "America/New_York", label: "Eastern, New York" },
  { value: "America/Toronto", label: "Eastern, Toronto" },
  { value: "America/Chicago", label: "Central, Chicago" },
  { value: "America/Menominee", label: "Central, Menominee, MI" },
  { value: "America/Winnipeg", label: "Central, Winnipeg" },
  { value: "America/Regina", label: "Central, Saskatchewan" },
  { value: "America/Denver", label: "Mountain, Denver" },
  { value: "America/Edmonton", label: "Mountain, Edmonton" },
  { value: "America/Phoenix", label: "Mountain, Arizona" },
  { value: "America/Los_Angeles", label: "Pacific, Los Angeles" },
  { value: "America/Vancouver", label: "Pacific, Vancouver" },
  { value: "America/Anchorage", label: "Alaska, Anchorage" },
  { value: "Pacific/Honolulu", label: "Hawaii, Honolulu" },
  { value: "America/Halifax", label: "Atlantic, Halifax" },
  { value: "America/Puerto_Rico", label: "Atlantic, Puerto Rico" },
  { value: "America/St_Johns", label: "Newfoundland" },
];

/** The region names of the IANA database, said as a person would. */
const REGION: Record<string, string> = {
  Africa: "Africa",
  America: "The Americas",
  Antarctica: "Antarctica",
  Arctic: "Arctic",
  Asia: "Asia",
  Atlantic: "Atlantic islands",
  Australia: "Australia",
  Europe: "Europe",
  Indian: "Indian Ocean",
  Pacific: "Pacific",
};

/** "America/Argentina/Buenos_Aires" reads "Buenos Aires, Argentina"; "Europe/London" reads "London". */
export function placeOf(zone: string): string {
  const parts = zone.split("/").map((p) => p.replace(/_/g, " "));
  return parts.length > 1 ? parts.slice(1).reverse().join(", ") : parts[0];
}

/** True when the server can keep time in this zone. */
export function isZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Every zone the runtime lists. Empty on a runtime that cannot list them; the common zones still show. */
function allZones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}

/**
 * The choices to draw for a facility whose stored zone is `current`. Each
 * zone appears once: a common zone is not repeated in its region, because a
 * select that lists one value twice can show the second copy as chosen.
 */
export function timezoneChoices(current: string, listed: string[] = allZones()): { saved: ZoneChoice | null; common: readonly ZoneChoice[]; regions: ZoneGroup[] } {
  const common = new Set(COMMON_ZONES.map((z) => z.value));
  const known = new Set(listed);
  const saved = current && !common.has(current) && !known.has(current) ? { value: current, label: `${current} (as saved)` } : null;
  const groups = new Map<string, ZoneChoice[]>();
  for (const zone of listed) {
    if (common.has(zone)) continue;
    const region = REGION[zone.split("/")[0]] ?? "Other";
    if (!groups.has(region)) groups.set(region, []);
    groups.get(region)!.push({ value: zone, label: placeOf(zone) });
  }
  const regions = [...groups].map(([label, zones]) => ({ label, zones: zones.sort((a, b) => a.label.localeCompare(b.label)) }));
  return { saved, common: COMMON_ZONES, regions };
}
