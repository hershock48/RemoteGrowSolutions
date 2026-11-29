/**
 * The address of a facility's live graphs, as the profile stores it. Only an
 * https address is ever drawn as a link (Home, every room).
 *
 * An address typed with http:// used to be thrown away while the page said
 * "Sensor platforms saved." Now it is kept with https:// in its place, and the
 * profile says so in that row. Aroya, Growlink and TrolMaster all serve their
 * dashboards over https, and a page that only answers on http could not be
 * opened from an https site anyway. Anything that is not a web address at
 * all (another scheme, no host) is refused, and the row keeps the address it
 * had; the profile's box stops those before they are sent.
 */

import type { SensorConnection } from "./types";

export type LiveLink = { ok: true; url: string; upgraded: boolean } | { ok: false };

/** The pattern the address box carries, so the browser stops what liveLink would refuse. HTML patterns have no "i" flag. */
export const LIVE_LINK_PATTERN = "[Hh][Tt][Tt][Pp][Ss]?://\\S+";

export function liveLink(typed: string): LiveLink {
  const t = typed.trim();
  if (!t) return { ok: true, url: "", upgraded: false };
  const upgraded = /^http:\/\//i.test(t);
  const url = upgraded ? `https://${t.slice(7)}` : t;
  if (!/^https:\/\/\S+$/i.test(url)) return { ok: false };
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !u.hostname) return { ok: false };
  } catch {
    return { ok: false };
  }
  return { ok: true, url, upgraded };
}

/** "Aroya", "Aroya and Growlink", "Aroya, Growlink and TrolMaster". */
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * A row of the saved sensor list as the profile's confirmation names it: by
 * platform, an Other row by its account, and a platform listed twice with
 * its account beside it, so two Aroya rows are told apart.
 */
export function rowName(rows: readonly SensorConnection[], i: number): string {
  const r = rows[i];
  if (r.platform === "Other") return r.account || "the other platform";
  const twice = rows.filter((x) => x.platform === r.platform).length > 1;
  return twice && r.account ? `${r.platform} (${r.account})` : r.platform;
}

/**
 * What "Sensor platforms saved." adds for the rows a save changed in a way
 * the person may not expect: an address now on https, a typed address that
 * was not kept (`had` says whether the row still has its old one), and a key
 * taken off by the tick. Rows come by name, in list order.
 */
export function savedLines({ upgraded, declined, keyOff }: { upgraded: string[]; declined: { name: string; had: boolean }[]; keyOff: string[] }): string[] {
  const lines: string[] = [];
  if (upgraded.length === 1) {
    lines.push(`The address for ${upgraded[0]} now starts with https:// instead of http://. Links open here only over https, so open it below to check the graphs load.`);
  } else if (upgraded.length > 1) {
    lines.push(`The addresses for ${and(upgraded)} now start with https:// instead of http://. Links open here only over https, so open each one below to check the graphs load.`);
  }
  if (declined.length === 1) {
    const [d] = declined;
    lines.push(`The address typed for ${d.name} was not saved, because it is not a web address. ${d.had ? "That row keeps the address it had." : "That row has no address on file."}`);
  } else if (declined.length > 1) {
    const had = declined.filter((d) => d.had).map((d) => d.name);
    const bare = declined.filter((d) => !d.had).map((d) => d.name);
    const after = !bare.length
      ? "Those rows keep the addresses they had."
      : !had.length
        ? "Those rows have no address on file."
        : `${and(had)} ${had.length === 1 ? "keeps the address it had" : "keep the addresses they had"}. ${and(bare)} ${bare.length === 1 ? "has" : "have"} no address on file.`;
    lines.push(`The addresses typed for ${and(declined.map((d) => d.name))} were not saved, because they are not web addresses. ${after}`);
  }
  if (keyOff.length === 1) lines.push(`The key on file for ${keyOff[0]} was removed.`);
  else if (keyOff.length > 1) lines.push(`The keys on file for ${and(keyOff)} were removed.`);
  return lines;
}
