import type { Room } from "./types";
import { STATUS_HEX } from "./status";

/**
 * The room, drawn from its own profile: a cutaway with two walls, rolling
 * benches on legs, a canopy on every bench, bar fixtures hung from rails, a
 * drip line down each bench in its feed zone's colour.
 *
 * FOUR THINGS IN IT ARE DATA, the rest is set dressing:
 *   benches, fixtures, plants, feed zones   the room profile
 *   plant size and colour                   the day of flower (`progress`)
 *   whether the lights are lit              the lighting schedule, now (`lit`)
 *   the floor's edge                        the room's status (`tone`)
 * So a room at day 10 looks different from one at day 52, and a room whose
 * lights are off is drawn dark. The wall units and the door are decoration
 * and say nothing about the real room. A room with no data has its floor
 * edge dashed, so the state does not rest on its colour.
 *
 * It is a schematic, never a survey. Fixtures and plants are spread evenly
 * and long runs are capped so a 60-light bench stays readable. The words
 * beside it (`drawingWords`) carry the profile's own counts, and say so when
 * the drawing stood in for one the profile does not have.
 *
 * WHY A STRING AND AN IMAGE. Drawn as markup in the page it weighed 58 KB a
 * card on Home and 73 KB on the room page, and every byte went out twice: as
 * HTML and again in the page's React payload, for a picture nothing on the
 * page ever changes (RF02). Now one plant, one light, one cone and one bench
 * are drawn once and placed with <use>, and components/RoomVisual shows the
 * result as an image from app/api/room-drawing, which the browser caches.
 * The address carries every input, so the picture is a pure function of it
 * and nothing about a facility is read to draw it.
 *
 * Painted back to front, one bench at a time (shadow, legs, tray, canopy,
 * light, rail, fixtures), so a near bench covers a far one the way it would
 * in the room.
 */

export type DrawTone = "ok" | "warn" | "miss" | "none";

/** What the picture is made from. Everything in it is a number or a word from a short list. */
export type DrawSpec = {
  /** Benches drawn, 1 to 12. */
  benches: number;
  /** The light total the drawing spreads across the benches. */
  lights: number;
  /** Plants, for how many a bench row shows. 0 when unknown. */
  plants: number;
  /** Feed zones drawn, 1 to `benches`. */
  zones: number;
  compact: boolean;
  /** Through flower, 0 to 1, or undefined. */
  progress?: number;
  /** Lights on now, off now, or unknown (drawn on). */
  lit?: boolean;
  tone: DrawTone;
};

/** Bump when the picture changes, so a cached copy is not served for the new one. */
export const DRAWING_VERSION = "1";

const ZONE = ["#F5A83C", "#8FD17A", "#F0722C", "#C9B8A6", "#FFEFA8", "#FF9E8C"];

export function benchesFor(room: Room): number {
  if (room.benches && room.benches > 0) return Math.min(12, Math.floor(room.benches));
  const lights = room.fixtureCount || 8;
  return Math.max(2, Math.min(8, Math.round(Math.sqrt(lights / 2.5))));
}

export function specOf(room: Room, o: { tone?: DrawTone; compact?: boolean; progress?: number; lit?: boolean }): DrawSpec {
  const benches = benchesFor(room);
  const lights = room.fixtureCount || benches * 4;
  return {
    benches,
    lights,
    plants: Math.round(lights * (room.plantsPerLight || 0)),
    zones: Math.min(benches, Math.max(1, Math.floor(room.feedZones ?? 1))),
    compact: !!o.compact,
    // Two places are plenty: a hundredth of a run is under a pixel of plant.
    progress: o.progress === undefined || !Number.isFinite(o.progress) ? undefined : Math.round(Math.min(1, Math.max(0, o.progress)) * 100) / 100,
    lit: o.lit,
    tone: o.tone ?? "none",
  };
}

/** The image's query string. */
export function specQuery(d: DrawSpec): string {
  const q = new URLSearchParams({ v: DRAWING_VERSION, b: String(d.benches), l: String(d.lights), n: String(d.plants), z: String(d.zones), t: d.tone });
  if (d.compact) q.set("c", "1");
  if (d.progress !== undefined) q.set("g", String(d.progress));
  if (d.lit !== undefined) q.set("lit", d.lit ? "1" : "0");
  return q.toString();
}

/** A spec from an address anybody can type, held to what the drawing can show. */
export function specFromQuery(q: URLSearchParams): DrawSpec {
  const n = (k: string, lo: number, hi: number, dflt: number) => {
    const v = Number(q.get(k));
    return q.get(k) === null || !Number.isFinite(v) ? dflt : Math.min(hi, Math.max(lo, Math.round(v)));
  };
  const benches = n("b", 1, 12, 4);
  const g = q.get("g");
  const tone = q.get("t");
  return {
    benches,
    lights: n("l", 1, 100000, benches * 4),
    plants: n("n", 0, 10000000, 0),
    zones: n("z", 1, benches, 1),
    compact: q.get("c") === "1",
    progress: g === null || !Number.isFinite(Number(g)) ? undefined : Math.min(1, Math.max(0, Number(g))),
    lit: q.get("lit") === "1" ? true : q.get("lit") === "0" ? false : undefined,
    tone: tone === "ok" || tone === "warn" || tone === "miss" ? tone : "none",
  };
}

/** The picture's size, for the page to hold its place before it arrives. */
export function drawingSize(d: DrawSpec): { width: number; height: number } {
  const depth = d.benches * 1.8 + (d.benches + 1) * 1.0;
  const padR = !d.compact && d.zones > 1 ? 40 : 8;
  const s = (560 - 8 - padR) / ((14 + depth) * 0.866);
  return { width: 560, height: Math.ceil(8 + 4.7 * s + (14 + depth) * 0.5 * s + 8) };
}

const f1 = (v: number) => v.toFixed(1);
const f2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** The picture as SVG text, and its size. */
export function drawing(d: DrawSpec): { svg: string; width: number; height: number } {
  const { benches, compact } = d;
  const lights = d.lights;
  const plants = d.plants;
  const zones = d.zones;
  const lightsPerBench = Math.max(1, Math.round(lights / benches));
  const drawnLights = Math.min(lightsPerBench, compact ? 6 : 8);
  const perRow = Math.min(Math.max(5, Math.round((plants || lights * 8) / benches / 2)), compact ? 9 : 13);
  const on = d.lit !== false;
  const stage = d.progress === undefined ? 0.6 : Math.min(1, Math.max(0, d.progress));
  const late = stage > 0.72;

  // Model units: benches run along x, are spaced along y, z is up.
  const L = 12;
  const BW = 1.8;
  const GAP = 1.0;
  const depth = benches * BW + (benches + 1) * GAP;
  const W = L + 2;
  const BH = 0.9;
  const TRAY = 0.2;
  const PH = 0.45 + 1.0 * stage;
  const LZ = 3.5;
  const WALL = 4.7;
  const RAIL = WALL - 0.3;
  const C = 0.866;
  const S = 0.5;
  const width = 560;
  const padR = !compact && zones > 1 ? 40 : 8;
  const s = (width - 8 - padR) / ((W + depth) * C);
  const ox = 8 + depth * C * s;
  const oy = 8 + WALL * s;
  const height = Math.ceil(oy + (W + depth) * S * s + 8);
  const xy = (x: number, y: number, z = 0): [number, number] => [ox + (x - y) * C * s, oy + (x + y) * S * s - z * s];
  const P = (x: number, y: number, z = 0) => xy(x, y, z).map(f1).join(",");
  const poly = (pts: [number, number, number][]) => pts.map((p) => P(...p)).join(" ");
  const seg = (a: [number, number, number], b: [number, number, number]) => {
    const [x1, y1] = xy(...a);
    const [x2, y2] = xy(...b);
    return `x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"`;
  };
  const edge = d.tone === "none" ? "#77604F" : STATUS_HEX[d.tone];
  const out: string[] = [];

  // The first bench, drawn once. Every other bench is this one moved along
  // the floor, so it is placed with <use>, its zone colour passed as `color`.
  const y0 = GAP;
  const y1 = y0 + BW;
  const ym = y0 + BW / 2;
  const x0 = 1;
  const x1 = 1 + L;
  const spacing = L / perRow;
  const plantRx = Math.min(spacing * 0.7, BW * 0.4) * C * s;
  const plantRy = PH * 0.33 * s + plantRx * 0.3;
  const hw = Math.min(0.62, (L / drawnLights) * 0.36);
  // One plant, standing at (0,0): its shadow there, its canopy above it.
  const lift = (0.14 + PH * 0.5) * s;
  const plant = [
    `<ellipse rx="${f1(plantRx * 0.5)}" ry="${f1(plantRx * 0.28)}" fill="#14100e"/>`,
    `<ellipse cy="${f1(-lift)}" rx="${f1(plantRx)}" ry="${f1(plantRy)}" fill="url(#p)" stroke="#234d20" stroke-width="0.5"/>`,
    late && !compact && on ? `<ellipse cx="${f1(-plantRx * 0.12)}" cy="${f1(-lift - plantRy * 0.5)}" rx="${f1(plantRx * 0.3)}" ry="${f1(plantRy * 0.26)}" fill="#e6f2b8" fill-opacity="0.75"/>` : "",
  ].join("");
  // One fixture and its light cone, at x = 0 along the bench.
  const fixture = [
    `<line ${seg([0, ym, LZ], [0, ym, RAIL])} stroke="#5A4A3F" stroke-width="0.6"/>`,
    `<polygon points="${poly([[-hw, y0 + 0.14, LZ], [hw, y0 + 0.14, LZ], [hw, y1 - 0.14, LZ], [-hw, y1 - 0.14, LZ]])}" fill="${on ? "#FFEFA8" : "#1b1614"}" fill-opacity="${on ? 0.1 : 0.85}" stroke="${on ? "#F5C96A" : "#5A4A3F"}" stroke-width="0.8"/>`,
    ...[-0.66, -0.22, 0.22, 0.66].map((b) => `<line ${seg([hw * b, y0 + 0.14, LZ], [hw * b, y1 - 0.14, LZ])} stroke="${on ? "#FFF3C2" : "#5A4A3F"}" stroke-width="${on ? 1.5 : 1}" stroke-linecap="round"/>`),
  ].join("");
  const cone = `<polygon points="${poly([[-hw, ym, LZ], [hw, ym, LZ], [hw * 1.7, ym, BH + PH * 0.7], [-hw * 1.7, ym, BH + PH * 0.7]])}" fill="url(#c)"/>`;
  // Screen offset of a move along the bench (dx) and across the floor (dy).
  const shift = (dx: number, dy: number) => [(dx - dy) * C * s, (dx + dy) * S * s] as const;
  const at = (href: string, dx: number, dy: number, extra = "") => {
    const [sx, sy] = shift(dx, dy);
    return `<use href="#${href}" x="${f2(sx)}" y="${f2(sy)}"${extra}/>`;
  };
  const bench: string[] = [
    `<polygon points="${poly([[x0 + 0.3, y0 + 0.35, 0], [x1 + 0.3, y0 + 0.35, 0], [x1 + 0.3, y1 + 0.35, 0], [x0 + 0.3, y1 + 0.35, 0]])}" fill="#000" fill-opacity="0.4"/>`,
    ...[x0 + 0.4, x0 + L / 2, x1 - 0.4].flatMap((lx) => [
      `<line ${seg([lx, y0 + 0.15, 0], [lx, y0 + 0.15, BH - TRAY])} stroke="#4a3d35" stroke-width="1.1"/>`,
      `<line ${seg([lx, y1 - 0.1, 0], [lx, y1 - 0.1, BH - TRAY])} stroke="#7a6658" stroke-width="1.3"/>`,
    ]),
    `<polygon points="${poly([[x0, y1, BH - TRAY], [x1, y1, BH - TRAY], [x1, y1, BH], [x0, y1, BH]])}" fill="#2c2420" stroke="#5A4A3F" stroke-width="0.6"/>`,
    `<polygon points="${poly([[x1, y0, BH - TRAY], [x1, y1, BH - TRAY], [x1, y1, BH], [x1, y0, BH]])}" fill="currentColor" fill-opacity="${zones > 1 ? 0.9 : 0.5}" stroke="#5A4A3F" stroke-width="0.6"/>`,
    `<polygon points="${poly([[x0, y0, BH], [x1, y0, BH], [x1, y1, BH], [x0, y1, BH]])}" fill="url(#t)" stroke="#6B5748" stroke-width="0.6"/>`,
  ];
  // The canopy: two staggered rows of plants a bench, placed from the first plant's spot.
  const [px, py] = xy(x0 + 0.25 * spacing, y0 + BW * 0.3, BH + 0.08);
  const plantsAt: string[] = [];
  for (const [rowIx, across] of [[0, 0.3], [1, 0.7]] as const)
    for (let k = 0; k < perRow; k++) plantsAt.push(at("pl", (k + (rowIx ? 0.75 : 0.25)) * spacing - 0.25 * spacing, BW * (across - 0.3)));
  bench.push(`<g transform="translate(${f2(px)} ${f2(py)})">${plantsAt.join("")}</g>`);
  bench.push(`<line ${seg([x0 + 0.05, y1 - 0.1, BH + 0.02], [x1 - 0.05, y1 - 0.1, BH + 0.02])} stroke="currentColor" stroke-opacity="0.95" stroke-width="${compact ? 1.2 : 1.6}"/>`);
  const lightX = (k: number) => x0 + ((k + 0.5) * L) / drawnLights;
  if (on) bench.push(Array.from({ length: drawnLights }, (_, k) => at("cn", lightX(k), 0)).join(""));
  bench.push(`<line ${seg([x0, ym, RAIL], [x1, ym, RAIL])} stroke="#4a3d35" stroke-width="1"/>`);
  bench.push(Array.from({ length: drawnLights }, (_, k) => at("fx", lightX(k), 0)).join(""));

  out.push(
    `<defs>`,
    `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${on ? "#1d1613" : "#12100f"}"/><stop offset="1" stop-color="#0b0808"/></linearGradient>`,
    `<linearGradient id="wb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#15100e"/><stop offset="1" stop-color="${on ? "#261d18" : "#191412"}"/></linearGradient>`,
    `<linearGradient id="wl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#110d0b"/><stop offset="1" stop-color="${on ? "#1e1713" : "#151110"}"/></linearGradient>`,
    `<radialGradient id="p" cx="0.36" cy="0.28" r="0.8"><stop offset="0" stop-color="${!on ? "#3f6a3a" : late ? "#b6d98a" : "#9bdc82"}"/><stop offset="0.55" stop-color="${!on ? "#2a4a28" : late ? "#5d9a4a" : "#4f9a43"}"/><stop offset="1" stop-color="${!on ? "#1a2e1a" : "#2c6328"}"/></radialGradient>`,
    `<linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFEFA8" stop-opacity="0.3"/><stop offset="1" stop-color="#FFEFA8" stop-opacity="0"/></linearGradient>`,
    `<linearGradient id="t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#57463a"/><stop offset="1" stop-color="#3b2f27"/></linearGradient>`,
    `<g id="pl">${plant}</g>`,
    `<g id="fx">${fixture}</g>`,
    `<g id="cn">${cone}</g>`,
    `<g id="bench">${bench.join("")}</g>`,
    `</defs>`
  );

  // The shell: two walls and the floor.
  out.push(`<polygon points="${poly([[0, 0, 0], [W, 0, 0], [W, 0, WALL], [0, 0, WALL]])}" fill="url(#wb)" stroke="#3a2d26" stroke-width="1"/>`);
  out.push(`<polygon points="${poly([[0, 0, 0], [0, depth, 0], [0, depth, WALL], [0, 0, WALL]])}" fill="url(#wl)" stroke="#3a2d26" stroke-width="1"/>`);
  out.push(`<line ${seg([0, 0, 0], [0, 0, WALL])} stroke="#4a3a30" stroke-width="1"/>`);
  // A door on the side wall and two air handlers on the back wall: decoration.
  if (!compact && depth > 5) {
    const [dx, dy] = xy(0, depth - 1.35, 1.3);
    out.push(`<polygon points="${poly([[0, depth - 2.5, 0], [0, depth - 1.1, 0], [0, depth - 1.1, 2.7], [0, depth - 2.5, 2.7]])}" fill="#0d0a09" stroke="#4a3a30" stroke-width="0.8"/>`, `<circle cx="${f1(dx)}" cy="${f1(dy)}" r="1.4" fill="#8a7566"/>`);
  }
  for (const ux of compact ? [] : [W * 0.3, W * 0.72]) {
    out.push(
      `<polygon points="${poly([[ux - 1, 0, 3.9], [ux + 1, 0, 3.9], [ux + 1, 0.5, 3.9], [ux - 1, 0.5, 3.9]])}" fill="#3a302a" stroke="#5A4A3F" stroke-width="0.6"/>`,
      `<polygon points="${poly([[ux + 1, 0, 2.9], [ux + 1, 0.5, 2.9], [ux + 1, 0.5, 3.9], [ux + 1, 0, 3.9]])}" fill="#241d19" stroke="#5A4A3F" stroke-width="0.6"/>`,
      `<polygon points="${poly([[ux - 1, 0.5, 2.9], [ux + 1, 0.5, 2.9], [ux + 1, 0.5, 3.9], [ux - 1, 0.5, 3.9]])}" fill="#2e2622" stroke="#5A4A3F" stroke-width="0.6"/>`,
      ...[3.15, 3.4, 3.65].map((z) => `<line ${seg([ux - 0.8, 0.5, z], [ux + 0.8, 0.5, z])} stroke="#6B5748" stroke-width="0.7"/>`)
    );
  }
  out.push(`<polygon points="${poly([[0, 0, 0], [W, 0, 0], [W, depth, 0], [0, depth, 0]])}" fill="url(#f)" stroke="${edge}" stroke-width="${d.tone === "none" ? 1 : 2.5}" stroke-linejoin="round"${d.tone === "miss" ? ` stroke-dasharray="7 5"` : ""}/>`);
  if (!compact) {
    const grid: string[] = [];
    for (let i = 0; i < Math.floor(W / 2); i++) grid.push(`<line ${seg([(i + 1) * 2, 0, 0], [(i + 1) * 2, depth, 0])}/>`);
    for (let i = 0; i < Math.floor(depth / 2); i++) grid.push(`<line ${seg([0, (i + 1) * 2, 0], [W, (i + 1) * 2, 0])}/>`);
    out.push(`<g stroke="#ffffff" stroke-opacity="0.035" stroke-width="1">${grid.join("")}</g>`);
  }

  // The benches, back to front.
  for (let i = 0; i < benches; i++) {
    const zone = Math.floor((i * zones) / benches);
    const tint = zones > 1 ? ZONE[zone % ZONE.length] : "#8a7566";
    out.push(at("bench", 0, i * (BW + GAP), ` color="${tint}"`));
  }

  // A tag off the near end of each zone's first bench.
  if (!compact && zones > 1) {
    for (let i = 0; i < benches; i++) {
      const zone = Math.floor((i * zones) / benches);
      if (i > 0 && Math.floor(((i - 1) * zones) / benches) === zone) continue;
      const [tx, ty] = xy(1 + L + 0.5, GAP + i * (BW + GAP) + BW, BH * 0.4);
      const tint = ZONE[zone % ZONE.length];
      out.push(
        `<rect x="${f1(tx + 2)}" y="${f1(ty - 9)}" width="30" height="18" rx="4" fill="#120d0c" stroke="${tint}" stroke-width="1"/>`,
        `<text x="${f1(tx + 17)}" y="${f1(ty + 4.5)}" text-anchor="middle" font-size="13" font-weight="700" fill="${tint}">Z${zone + 1}</text>`
      );
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif">${out.join("")}</svg>`;
  return { svg, width, height };
}

/**
 * The drawing in words: the image's text alternative, and the caption under
 * it. Every count is the profile's own. A count the profile lacks is said to
 * be missing, never replaced by the number the drawing made up to have
 * something to draw (RA08: 16 benches read as 12, a blank room as "2
 * benches, 8 lights").
 */
export function drawingWords(room: Room, o: { progress?: number; lit?: boolean }): { label: string; caption: string } {
  const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  const benches = room.benches && room.benches > 0 ? Math.floor(room.benches) : 0;
  const fixtures = room.fixtureCount > 0 ? room.fixtureCount : 0;
  const plants = fixtures && room.plantsPerLight > 0 ? Math.round(fixtures * room.plantsPerLight) : 0;
  const zones = room.feedZones && room.feedZones > 0 ? Math.floor(room.feedZones) : 0;
  const drawn = benchesFor(room);
  const counts = [
    benches ? `${plural(benches, "bench", "benches")}${benches > drawn ? ` (${drawn} drawn)` : ""}` : "benches not recorded",
    fixtures ? plural(fixtures, "light", "lights") : "lights not recorded",
    ...(plants ? [`about ${plural(plants, "plant", "plants")}`] : []),
    zones ? plural(zones, "feed zone", "feed zones") : "feed zones not recorded",
  ];
  const standIn = !benches || !fixtures;
  const now = o.lit === undefined ? [] : [o.lit ? "lights on now" : "lights off now"];
  const sqft = room.canopySqft ? [`${room.canopySqft.toLocaleString("en-US")} sq ft`] : [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const zonesDrawn = Math.min(drawn, Math.max(1, zones || 1));
  const caption =
    `${cap([...counts, ...sqft, ...now].join(" · "))}. ` +
    `Drawn from the room profile${standIn ? ", with a stand-in for what is not recorded" : ""}` +
    `${o.progress === undefined ? "" : "; the plants are sized to the day of flower"}` +
    `${zonesDrawn > 1 ? "; drip lines and bench ends are coloured by feed zone" : ""}.`;
  const label = `${room.name}: ${[...counts, ...(o.lit === undefined ? [] : [o.lit ? "lights on" : "lights off"])].join(", ")}.${standIn ? " The drawing uses a stand-in for what is not recorded." : ""}`;
  return { label, caption };
}
