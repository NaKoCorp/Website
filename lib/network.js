// The network page: the census written by `barking census` (Barking CLI),
// validated, and the dot map it is drawn on.
//
// The census is untrusted input (nodes describe themselves), so every field
// is checked against a strict shape and anything that looks like an IP
// address is dropped: addresses never reach the site.

import { createRequire } from "node:module";
import { feature } from "topojson-client";

const require = createRequire(import.meta.url);

export const SCHEMA = 1;
const MAX_NODES = 1000;
const MAX_TEXT = 64;
const TIERS = new Set(["low", "medium", "high", "full"]);
const ORIGINS = new Set(["matches", "mismatch", "unverifiable"]);
const ID = /^[A-Z2-7]{8}$/;
const COUNTRY = /^[A-Z]{2}$/;
// Dotted quads and anything with two colons between hex groups.
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;
const IPV6 = /[0-9a-f]{0,4}:[0-9a-f]{0,4}:/i;

const isInt = (v, max) => Number.isSafeInteger(v) && v >= 0 && v <= max;

/** Printable ASCII, at most MAX_TEXT bytes, never an address; else null. */
export function cleanText(v) {
  if (typeof v !== "string" || !v || v.length > MAX_TEXT) return null;
  if (!/^[\x20-\x7E]+$/.test(v)) return null;
  if (IPV4.test(v) || IPV6.test(v)) return null;
  return v;
}

// What a version string needs: letters, digits, dots, plus and minus, as in
// "0.17.0", "1.2.3-rc.1" or "1.2.3+build.5". Anything else is dropped.
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

/** A version string: cleanText, and only the characters a version needs; else null. */
export function cleanVersion(v) {
  const text = cleanText(v);
  return text !== null && VERSION.test(text) ? text : null;
}

function cleanNode(n) {
  if (!n || typeof n !== "object" || !ID.test(n.id)) return null;
  const code = (v) => (typeof v === "string" && COUNTRY.test(v) ? v : null);
  return {
    id: n.id,
    in_table: n.in_table === true,
    country: code(n.country),
    ip_country: code(n.ip_country),
    asn: isInt(n.asn, 2 ** 32 - 1) && n.asn > 0 ? n.asn : null,
    as_name: cleanText(n.as_name),
    origin: ORIGINS.has(n.origin) ? n.origin : "unverifiable",
    software: cleanVersion(n.software),
    protocol: isInt(n.protocol, 65535) ? n.protocol : null,
    uptime_secs: isInt(n.uptime_secs, 2 ** 40) ? n.uptime_secs : null,
    storage: TIERS.has(n.storage) ? n.storage : null,
    wake: TIERS.has(n.wake) ? n.wake : null,
  };
}

/**
 * The census as the site may publish it, or null if `raw` is not a census
 * of this schema. Ill-formed nodes are dropped, never repaired.
 */
export function cleanCensus(raw) {
  if (!raw || typeof raw !== "object" || raw.schema !== SCHEMA) return null;
  if (!isInt(raw.generated_at, 2 ** 40) || !Array.isArray(raw.nodes)) return null;
  const seen = new Set();
  const nodes = [];
  for (const n of raw.nodes.slice(0, MAX_NODES)) {
    const node = cleanNode(n);
    if (node && !seen.has(node.id)) {
      seen.add(node.id);
      nodes.push(node);
    }
  }
  nodes.sort((a, b) => (a.country ?? "ZZ").localeCompare(b.country ?? "ZZ") || a.id.localeCompare(b.id));
  return {
    schema: SCHEMA,
    generated_at: raw.generated_at,
    ipdb: cleanText(raw.ipdb),
    truncated: raw.truncated === true,
    unreachable: isInt(raw.unreachable, MAX_NODES * 10) ? raw.unreachable : 0,
    nodes,
  };
}

/**
 * One census out of several cleaned ones, newest CLI first: a release only
 * talks to relays of its own protocol, so the Pages workflow runs the CLI of
 * several releases and merges what they saw. A node seen twice keeps the
 * report of the highest protocol, and is in the table if any census says so.
 * Null when there is nothing to merge.
 *
 * `unreachable` is a lower bound: each census counts the relays it found but
 * could not talk to, including those another release did talk to, and only
 * counts are published, not identifiers.
 */
export function mergeCensuses(censuses) {
  const list = censuses.filter(Boolean);
  if (!list.length) return null;
  const byId = new Map();
  for (const c of list) {
    for (const n of c.nodes) {
      const seen = byId.get(n.id);
      if (!seen) byId.set(n.id, n);
      else {
        const keep = (n.protocol ?? -1) > (seen.protocol ?? -1) ? n : seen;
        byId.set(n.id, { ...keep, in_table: seen.in_table || n.in_table });
      }
    }
  }
  const found = Math.max(...list.map((c) => c.nodes.length + c.unreachable));
  return cleanCensus({
    schema: SCHEMA,
    generated_at: Math.max(...list.map((c) => c.generated_at)),
    ipdb: list.find((c) => c.ipdb)?.ipdb ?? null,
    truncated: list.some((c) => c.truncated),
    unreachable: Math.max(0, found - byId.size),
    nodes: [...byId.values()],
  });
}

/** A census that saw nothing, at `now` (Unix seconds). */
export function emptyCensus(now) {
  return { schema: SCHEMA, generated_at: now, ipdb: null, truncated: false, unreachable: 0, nodes: [] };
}

const semver = (v) => (v ?? "").split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);

/** Nodes per version they report, newest protocol and version first. */
export function byVersion(nodes) {
  const counts = new Map();
  for (const n of nodes) {
    if (!n.software) continue;
    const key = `${n.software}\u0000${n.protocol ?? ""}`;
    const v = counts.get(key) ?? { software: n.software, protocol: n.protocol, count: 0 };
    v.count += 1;
    counts.set(key, v);
  }
  return [...counts.values()].sort((a, b) => {
    const p = (b.protocol ?? -1) - (a.protocol ?? -1);
    if (p) return p;
    const [x, y] = [semver(a.software), semver(b.software)];
    return y[0] - x[0] || y[1] - x[1] || y[2] - x[2] || a.software.localeCompare(b.software);
  });
}

/** Countries holding at least one node, most nodes first. */
export function byCountry(nodes) {
  const counts = new Map();
  for (const n of nodes) if (n.country) counts.set(n.country, (counts.get(n.country) ?? 0) + 1);
  return [...counts]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/** Distinct network operators (autonomous systems). */
export function operatorCount(nodes) {
  return new Set(nodes.map((n) => n.asn).filter(Boolean)).size;
}

/** "1 d 1 h", "3 h", "12 min"; `lang` picks the day unit. */
export function formatUptime(secs, lang) {
  if (secs == null) return null;
  const day = lang === "fr" ? "j" : "d";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  if (d) return h ? `${d} ${day} ${h} h` : `${d} ${day}`;
  if (h) return `${h} h`;
  return `${Math.max(1, Math.floor(secs / 60))} min`;
}

/** Country name in `lang`, or the code when the runtime has no name. */
export function countryName(code, lang) {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

// --- Dot map -------------------------------------------------------------

// Equirectangular, Antarctica cut: the map spans 84°N to 58°S. Three units
// per degree keep every dot on a whole coordinate, 6 apart both ways: an
// uneven spacing (5.5, then 5.6) shows as rows drifting against each other.
export const MAP = { width: 1080, latTop: 84, latBottom: -58, step: 2 };
MAP.height = Math.round((MAP.width * (MAP.latTop - MAP.latBottom)) / 360);
// The distance between two dots, in map units: a dot sits at the centre of
// its cell, half a pitch from the cell's edge.
MAP.pitch = MAP.width / (360 / MAP.step);

const x = (lon) => ((lon + 180) / 360) * MAP.width;
const y = (lat) => ((MAP.latTop - lat) / (MAP.latTop - MAP.latBottom)) * MAP.height;
const round = (v) => Math.round(v * 10) / 10;

// Natural Earth features without an ISO numeric code in world-atlas.
const BY_NAME = { Kosovo: "XK", Somaliland: "SO", "N. Cyprus": "CY" };

function ringContains(ring, lon, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// A polygon is its outer ring and its holes: inside an odd number of rings.
const polygonContains = (rings, lon, lat) =>
  rings.reduce((inside, ring) => (ringContains(ring, lon, lat) ? !inside : inside), false);

// A ring crossing the antimeridian jumps from +180° to -180° between two
// vertices (Russia, Fiji): tested as is, it holds a whole band of latitude.
// Such a polygon is unwrapped to 0..360°, and a point is tested at lon and
// lon + 360.
const crosses = (ring) => ring.some(([lon], i) => i > 0 && Math.abs(lon - ring[i - 1][0]) > 180);
const unwrap = (rings) => rings.map((ring) => ring.map(([lon, lat]) => [lon < 0 ? lon + 360 : lon, lat]));

function bbox(rings) {
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const [lon, lat] of rings[0]) {
    w = Math.min(w, lon);
    e = Math.max(e, lon);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  return [w, s, e, n];
}

const ringArea = (ring) =>
  Math.abs(ring.reduce((a, [x1, y1], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    return a + x1 * y2 - x2 * y1;
  }, 0)) / 2;

let cached;

/**
 * Land dots on a 2° grid, by ISO alpha-2 country, and an anchor per country
 * (the mean of the dots of its largest polygon, else that polygon's mean
 * vertex): where its relay marker's place is sought (see placeOf). Computed
 * once per build.
 */
export function dotMap() {
  if (cached) return cached;
  const countries = require("i18n-iso-countries");
  const world = require("world-atlas/countries-50m.json");
  const shapes = [];
  for (const f of feature(world, world.objects.countries).features) {
    const code = f.id ? countries.numericToAlpha2(f.id) : BY_NAME[f.properties.name];
    if (!code || code === "AQ") continue;
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const largest = polys.reduce((a, p) => (ringArea(p[0]) > ringArea(a[0]) ? p : a));
    for (const original of polys) {
      const wrapped = original.some(crosses);
      const rings = wrapped ? unwrap(original) : original;
      shapes.push({ code, rings, wrapped, box: bbox(rings), main: original === largest });
    }
  }

  const dots = new Map();
  const mainDots = new Map();
  const half = MAP.step / 2;
  for (let lat = MAP.latTop - half; lat > MAP.latBottom; lat -= MAP.step) {
    for (let lon = -180 + half; lon < 180; lon += MAP.step) {
      const inside = (s, l) =>
        l >= s.box[0] && l <= s.box[2] && lat >= s.box[1] && lat <= s.box[3] && polygonContains(s.rings, l, lat);
      const hit = shapes.find((s) => inside(s, lon) || (s.wrapped && inside(s, lon + 360)));
      if (!hit) continue;
      const p = [round(x(lon)), round(y(lat))];
      if (!dots.has(hit.code)) dots.set(hit.code, []);
      dots.get(hit.code).push(p);
      if (hit.main) {
        if (!mainDots.has(hit.code)) mainDots.set(hit.code, []);
        mainDots.get(hit.code).push(p);
      }
    }
  }

  const anchors = new Map();
  for (const s of shapes) {
    if (!s.main || anchors.has(s.code)) continue;
    let mx;
    let my;
    const pts = mainDots.get(s.code);
    if (pts) {
      mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    } else {
      // Mean vertex, in the ring's own (possibly unwrapped) longitudes.
      const ring = s.rings[0];
      const lon = ring.reduce((a, v) => a + v[0], 0) / ring.length;
      mx = x(lon > 180 ? lon - 360 : lon);
      my = y(ring.reduce((a, v) => a + v[1], 0) / ring.length);
    }
    anchors.set(s.code, [round(mx), round(my)]);
  }
  cached = { dots, anchors };
  return cached;
}

/** One SVG path drawing `points` as dots (zero-length segments, round caps). */
export const dotPath = (points) => points.map(([px, py]) => `M${px} ${py}h0`).join("");

// --- Relay markers ----------------------------------------------------------
//
// A relay marker is the relay's shape of a sky: a plus of five dots, on cells
// of the map's grid (180 x 71 cells of one pitch, 2 degrees each), with fewer
// dots where the grid's edge cuts it (Fiji's or Wallis and Futuna's, whose
// place is on column 0, has four). Cell [i, j] is centred at (i + 1/2,
// j + 1/2) pitches. The grid does not wrap: the map is cut at the
// antimeridian, so a plus or its clear ring stops at the west and east edges
// and never reads or changes a cell on the other side (gridCells).
//
// The rules, for any census, countries taken in the build's order (byCountry:
// most relays first, then by code):
//
// 1. A plus has one place and never moves. A country's place is its own cell
//    nearest its anchor (ties by row, then column) when that cell is at most
//    PLACE_REACH (3) cells from the anchor's cell, and the anchor's own cell
//    otherwise: a country with no cell on the grid, or whose nearest cell is
//    further, as an overseas territory is. Nothing else is ever a candidate.
// 2. Close neighbours share a plus. A country whose place is free sets its
//    plus there. A country whose plus would overlap, touch or reach into the
//    clear ring of a plus already set (its place within SHARE_REACH cells of
//    that plus, about 4.1) sets none: the nearest such plus stands for it.
//    Every country still lights its own cells and is named, with its count,
//    in the list under the map and in the table. There is no search, no
//    error and nothing to converge.
// 3. The clear ring is one cell around a plus (the cells touching it, side or
//    corner: the 5 x 5 square without its corners). On Paper a plus and a lit
//    dot differ by 1.37:1 in colour, so the plus is told by its form, which
//    reads only where one empty cell parts it from every dot of its size.
//    The ring takes the lit dots of the countries its plus stands for; it
//    never takes the last lit dot of a lit country it does not stand for:
//    that dot stays lit (the one furthest from the other plus).
// 4. A census country with no shape on the map (no anchor) is not drawn and
//    never fails the build: mapLayers returns it in `missing`, the build
//    warns naming it, and the page says it in words.
//
// So: every plus sits on its own country's cell within 3 cells of its anchor,
// or on its anchor's cell; no two pluses share, overlap or touch; and every
// country with relays is stood for by a plus at most SHARE_REACH cells from
// its own place.

const COLS = MAP.width / MAP.pitch;
const ROWS = Math.round(MAP.height / MAP.pitch);
export const PLACE_REACH = 3;
const cellOf = ([px, py]) => [Math.floor(px / MAP.pitch), Math.floor(py / MAP.pitch)];
const centreOf = ([i, j]) => [i * MAP.pitch + MAP.pitch / 2, j * MAP.pitch + MAP.pitch / 2];
const inGrid = ([i, j]) => i >= 0 && i < COLS && j >= 0 && j < ROWS;
// A cell's key, or null off the grid: nothing wraps to the other edge.
const cellKey = (c) => (inGrid(c) ? c[1] * COLS + c[0] : null);
const add = ([i, j], [dx, dy]) => [i + dx, j + dy];
// The keys of the cells at `offsets` from `cell` that are on the grid.
const keysAt = (cell, offsets) => offsets.map((o) => cellKey(add(cell, o))).filter((k) => k !== null);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const PLUS = [[0, -1], [-1, 0], [0, 0], [1, 0], [0, 1]];
// The plus and its clear ring: the 5 x 5 square without its corners.
const CLEAR = [];
for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) < 4) CLEAR.push([dx, dy]);
const inClear = ([dx, dy]) => Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && Math.abs(dx) + Math.abs(dy) < 4;
// Where a second plus, offset by [dx, dy], would put a dot on a plus at
// [0, 0] or in its clear ring (or the reverse: the relation is symmetric).
const NEAR = [];
for (let dy = -5; dy <= 5; dy++) {
  for (let dx = -5; dx <= 5; dx++) {
    if (PLUS.some(([ax, ay]) => PLUS.some(([bx, by]) => inClear([dx + ax - bx, dy + ay - by])))) NEAR.push([dx, dy]);
  }
}
const NEAR_KEYS = new Set(NEAR.map(([dx, dy]) => `${dx} ${dy}`));
/**
 * The cells a plus centred on `cell` covers ("plus") or clears ("ring": the
 * plus and its clear ring), as [i, j], read back from the keys the placement
 * uses: what the drawing touches, and nothing across the map's edge.
 */
export function gridCells(cell, which) {
  return keysAt(cell, which === "ring" ? CLEAR : PLUS).map((k) => [k % COLS, Math.floor(k / COLS)]);
}

/** The furthest a country's place is from the plus that stands for it, in cells. */
export const SHARE_REACH = Math.max(...NEAR.map(([dx, dy]) => Math.hypot(dx, dy)));

/** A country's place (rule 1): { cell, own, distance } from its anchor's cell. */
function placeOf(code, dots, anchors) {
  const anchor = cellOf(anchors.get(code));
  let best = null;
  for (const c of (dots.get(code) ?? []).map(cellOf)) {
    const d = dist(c, anchor);
    if (!best || d < best.distance || (d === best.distance && cellKey(c) < cellKey(best.cell))) best = { cell: c, distance: d };
  }
  if (best && best.distance <= PLACE_REACH) return { ...best, own: true };
  return { cell: anchor, distance: 0, own: false };
}

/**
 * The pluses for `countries` ([{ code }], in the build's order). Returns
 * `pluses` ([{ code, cell, centre, own, stands: [codes] }]), `standing` (a
 * Map of each drawn country to { by, distance }: the code of the plus that
 * stands for it and how far that plus is from its own place), `lit` (a Map
 * of each drawn country to its lit dots once the rings are cleared),
 * `removed` (how many lit dots the rings took) and `missing` (codes with no
 * shape on the map).
 */
export function placeRelays(countries) {
  const { dots, anchors } = dotMap();
  const pluses = [];
  const standing = new Map();
  const missing = [];
  for (const { code } of countries) {
    if (!anchors.has(code)) {
      missing.push(code);
      continue;
    }
    const place = placeOf(code, dots, anchors);
    let by = null;
    for (const q of pluses) {
      if (!NEAR_KEYS.has(`${place.cell[0] - q.cell[0]} ${place.cell[1] - q.cell[1]}`)) continue;
      if (!by || dist(place.cell, q.cell) < dist(place.cell, by.cell)) by = q;
    }
    if (by) {
      by.stands.push(code);
      standing.set(code, { by: by.code, distance: dist(place.cell, by.cell) });
    } else {
      pluses.push({ code, cell: place.cell, centre: centreOf(place.cell), own: place.own, stands: [code] });
      standing.set(code, { by: code, distance: 0 });
    }
  }

  // Rule 3: each ring clears the lit dots of what its plus stands for, and
  // the others' too, but for a country's last lit dot.
  const plusCells = new Set();
  const ringOf = new Map(); // plus code -> its ring's cell keys
  for (const q of pluses) {
    for (const k of keysAt(q.cell, PLUS)) plusCells.add(k);
    ringOf.set(q.code, new Set(keysAt(q.cell, CLEAR)));
  }
  const lit = new Map();
  let removed = 0;
  for (const code of standing.keys()) {
    const pts = dots.get(code) ?? [];
    const own = pts.filter((p) => !plusCells.has(cellKey(cellOf(p))));
    const mine = ringOf.get(standing.get(code).by);
    const afterOwn = own.filter((p) => !mine.has(cellKey(cellOf(p))));
    const others = pluses.filter((q) => q.code !== standing.get(code).by);
    const inOther = (p) => others.some((q) => ringOf.get(q.code).has(cellKey(cellOf(p))));
    let after = afterOwn.filter((p) => !inOther(p));
    if (!after.length && afterOwn.length) {
      // Keep the dot furthest from the other pluses (ties by cell).
      const far = (p) => Math.min(...others.map((q) => dist(cellOf(p), q.cell)));
      after = [afterOwn.reduce((a, p) => (far(p) > far(a) || (far(p) === far(a) && cellKey(cellOf(p)) < cellKey(cellOf(a))) ? p : a))];
    }
    removed += own.length - after.length;
    lit.set(code, after);
  }
  return { pluses, standing, lit, removed, missing };
}

/**
 * The relay's plus, centred on the cell at `centre` (map units): five dots,
 * fewer where the grid's edge cuts it.
 */
export function relayPlus(centre) {
  return gridCells(cellOf(centre), "plus").map(centreOf);
}

/**
 * What the page draws: the quiet land, each country holding nodes with its
 * lit dots, and the pluses (rules above). A lit dot taken by a ring is drawn
 * as land, an off dot. `lit` keeps the census order; a country's `relay` is
 * its own plus, or "" when another plus stands for it (`by`).
 */
export function mapLayers(countriesWithNodes) {
  const { dots } = dotMap();
  const { pluses, standing, lit, removed, missing } = placeRelays(countriesWithNodes);
  const plusOf = new Map(pluses.map((q) => [q.code, q]));
  const plusDots = new Set(pluses.flatMap((q) => relayPlus(q.centre).map(([x, y]) => `${x} ${y}`)));
  const land = [];
  for (const [code, pts] of dots) {
    const kept = new Set((lit.get(code) ?? []).map(([x, y]) => `${x} ${y}`));
    for (const pt of pts) {
      const k = `${pt[0]} ${pt[1]}`;
      if (!plusDots.has(k) && !kept.has(k)) land.push(pt);
    }
  }
  return {
    width: MAP.width,
    height: MAP.height,
    land: dotPath(land),
    lit: countriesWithNodes
      .filter((c) => standing.has(c.code))
      .map((c) => {
        const own = plusOf.get(c.code);
        return {
          ...c,
          path: dotPath(lit.get(c.code)),
          relay: own ? dotPath(relayPlus(own.centre)) : "",
          centre: own ? own.centre : null,
          by: standing.get(c.code).by,
          distance: standing.get(c.code).distance,
        };
      }),
    pluses: pluses.length,
    removed,
    missing,
  };
}
