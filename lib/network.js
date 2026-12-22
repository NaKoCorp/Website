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
    software: cleanText(n.software),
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
 * vertex): where its count marker sits. Computed once per build.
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

// Relay markers closer than this (map units, 12 cells) are pushed apart
// along the line between them, so two neighbouring countries keep their own
// plus and their own count. The page shows the count links on maps wide
// enough that 72 units keep two links apart (network.css); below that, a
// list of the same links.
export const MARKER_GAP = 72;

// The cells a plus needs: its centre stays one cell inside every edge.
const clampX = (v) => Math.min(MAP.width - 1.5 * MAP.pitch, Math.max(1.5 * MAP.pitch, v));
const clampY = (v) => Math.min(MAP.height - 1.5 * MAP.pitch, Math.max(1.5 * MAP.pitch, v));

/**
 * Anchors moved apart pairwise until no two are closer than MARKER_GAP,
 * kept inside the map at every pass, so that a spread never pushes two
 * markers past an edge onto one place.
 */
export function spreadMarkers(points) {
  const out = points.map(([px, py]) => [clampX(px), clampY(py)]);
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j][0] - out[i][0];
        const dy = out[j][1] - out[i][1];
        const d = Math.hypot(dx, dy);
        if (d >= MARKER_GAP) continue;
        // Two markers on one point part along the row, west then east.
        const [ux, uy] = d ? [dx / d, dy / d] : [1, 0];
        const push = (MARKER_GAP - d) / 2;
        out[i] = [clampX(out[i][0] - ux * push), clampY(out[i][1] - uy * push)];
        out[j] = [clampX(out[j][0] + ux * push), clampY(out[j][1] + uy * push)];
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out.map(([px, py]) => [round(px), round(py)]);
}

// The centre of the cell holding a point.
const snap = (v) => Math.round((v - MAP.pitch / 2) / MAP.pitch) * MAP.pitch + MAP.pitch / 2;

/**
 * Where each relay marker sits: the anchors, spread apart, each moved to the
 * centre of the nearest cell of the dot grid. A cell is 6 units and the
 * spread keeps markers at least 72 apart, so two markers end at least 11
 * cells apart: two countries whose anchors fall on one cell (or the same
 * point) are parted before they are placed, and never share a cell.
 */
export const placeRelays = (points) =>
  spreadMarkers(points).map(([px, py]) => [clampX(snap(px)), clampY(snap(py))]);

/** The relay's plus of five dots, centred on the cell at `centre`. */
export function relayPlus([cx, cy]) {
  const p = MAP.pitch;
  return [[cx, cy - p], [cx - p, cy], [cx, cy], [cx + p, cy], [cx, cy + p]];
}

/**
 * The cells around the plus that hold no lit dot: the rest of the 5 x 5
 * cells centred on it, so that one empty cell parts it from its country on
 * every side, diagonals included.
 */
export function relayRing([cx, cy]) {
  const p = MAP.pitch;
  const ring = [];
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      if (Math.abs(dx) + Math.abs(dy) > 1) ring.push([cx + dx * p, cy + dy * p]);
    }
  }
  return ring;
}

/**
 * What the page draws: the quiet land, then each country holding nodes with
 * its dots, its relay marker and its count. A country too small for a dot
 * keeps its marker alone.
 *
 * A relay marker is the relay's shape of a sky: a plus of five dots on cells
 * of the grid. Its five cells draw the plus and nothing else, and the other
 * cells of the 5 x 5 square around its centre (relayRing) hold no lit dot
 * (land there stays an off dot), so that the plus reads as a shape and not
 * as five more dots of its country. A small country gives some of its dots
 * to that clearing; the table still names it.
 */
export function mapLayers(countriesWithNodes) {
  const { dots, anchors } = dotMap();
  const placed = countriesWithNodes.filter((c) => anchors.has(c.code));
  const centres = placeRelays(placed.map((c) => anchors.get(c.code)));
  const key = ([px, py]) => `${px} ${py}`;
  const plus = new Set(centres.flatMap((c) => relayPlus(c).map(key)));
  const clear = new Set(centres.flatMap((c) => relayRing(c).map(key)));
  const lit = new Set(placed.map((c) => c.code));
  const land = [];
  const litDots = new Map();
  for (const [code, pts] of dots) {
    for (const pt of pts) {
      const k = key(pt);
      if (plus.has(k)) continue;
      if (lit.has(code) && !clear.has(k)) {
        if (!litDots.has(code)) litDots.set(code, []);
        litDots.get(code).push(pt);
      } else land.push(pt);
    }
  }
  return {
    width: MAP.width,
    height: MAP.height,
    land: dotPath(land),
    lit: placed.map((c, i) => ({
      ...c,
      path: dotPath(litDots.get(c.code) ?? []),
      relay: dotPath(relayPlus(centres[i])),
      anchor: centres[i],
    })),
  };
}
