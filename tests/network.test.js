import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import {
  byCountry,
  byVersion,
  cleanCensus,
  dotMap,
  cleanText,
  cleanVersion,
  emptyCensus,
  formatUptime,
  mapLayers,
  mergeCensuses,
  operatorCount,
  placeRelays,
  MAP,
  PLACE_REACH,
  SHARE_REACH,
  gridCells,
} from "../lib/network.js";

const FIXTURE = "tests/fixtures/census.json";
// The relay table and every word of the page, as they were before the map
// took the dot grid: the map changes its drawing, not its words, but for the
// changes listed in WORDS_CHANGED.
const BEFORE = "tests/fixtures/network-page.json";
// The words the map meant to change, and nothing else: the count boxes left
// the map (each count is in the list of countries under it and in the table),
// and the caption says what a plus is and that one may stand for close
// countries. Words are compared with each run of white space, a no-break
// space included, read as one space.
const WORDS_CHANGED = {
  en: [
    [". 1 1 1 ", ". "],
    ["A lit country holds at least one relay; the number counts them.", "A plus of five dots marks relays. Where countries are close, one plus stands for all of them, and the dots around it stay dark so that it reads: a country that holds relays may show neither a plus nor a lit dot of its own. Elsewhere, a lit country holds at least one relay. The list under the map names each country and its count."],
  ],
  fr: [
    [". 1 1 1 ", ". "],
    ["Un pays allumé héberge au moins un relais ; le nombre les compte.", "Une croix de cinq points marque des relais. Là où des pays sont proches, une seule croix les représente tous, et les points qui l’entourent restent éteints pour qu’elle se lise : un pays qui héberge des relais peut donc n’avoir ni croix ni point allumé. Ailleurs, un pays allumé héberge au moins un relais. La liste sous la carte nomme chaque pays et son nombre de relais."],
  ],
};
// Nothing reads a table row's country any more: the attribute left the rows.
const TABLE_CHANGED = [/ data-country="[A-Z]{2}"/g, ""];
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;

const fixture = async () => JSON.parse(await readFile(FIXTURE, "utf8"));

test("a census keeps well-formed nodes once and drops the rest", async () => {
  const c = cleanCensus(await fixture());
  assert.deepEqual(c.nodes.map((n) => n.id), ["CCCCDDDD", "EEEEFFFF", "AAAABBBB"]);
  assert.equal(c.unreachable, 1);
  assert.equal(c.ipdb, "2026-11");
});

test("no field of a census can carry an address", async () => {
  const c = cleanCensus(await fixture());
  const de = c.nodes.find((n) => n.id === "EEEEFFFF");
  assert.equal(de.as_name, null);
  assert.equal(de.software, null);
  assert.doesNotMatch(JSON.stringify(c), IPV4);
  assert.equal(cleanText("fe80::1"), null);
  assert.equal(cleanText("OVH - OVH SAS, FR"), "OVH - OVH SAS, FR");
});

test("a census of another schema, or not a census, is refused", () => {
  assert.equal(cleanCensus({ schema: 2, generated_at: 1, nodes: [] }), null);
  assert.equal(cleanCensus({ schema: 1, nodes: [] }), null);
  assert.equal(cleanCensus(null), null);
});

test("countries, operators and uptimes", async () => {
  const c = cleanCensus(await fixture());
  assert.deepEqual(byCountry(c.nodes), [
    { code: "CA", count: 1 },
    { code: "DE", count: 1 },
    { code: "FR", count: 1 },
  ]);
  assert.equal(operatorCount(c.nodes), 3);
  assert.equal(formatUptime(90000, "en"), "1 d 1 h");
  assert.equal(formatUptime(90000, "fr"), "1 j 1 h");
  assert.equal(formatUptime(7200, "en"), "2 h");
  assert.equal(formatUptime(30, "en"), "1 min");
});

const node = (id, software, protocol, extra = {}) => ({
  id, in_table: false, country: "FR", ip_country: "FR", asn: 64496, as_name: null, origin: "matches",
  software, protocol, uptime_secs: 60, storage: "low", wake: null, ...extra,
});
const census = (nodes, extra = {}) => cleanCensus({ schema: 1, generated_at: 100, ipdb: null, truncated: false, unreachable: 0, nodes, ...extra });

test("censuses of several releases merge into one list of relays", () => {
  const newest = census([node("AAAAAAAA", "0.12.0", 6), node("BBBBBBBB", "0.12.0", 6)], { generated_at: 200, ipdb: "2026-12", unreachable: 3 });
  const older = census([node("CCCCCCCC", "0.9.0", 5, { in_table: true }), node("AAAAAAAA", "0.9.0", 5, { in_table: true })], { unreachable: 2, truncated: true });
  const m = mergeCensuses([newest, null, older]);
  assert.deepEqual(m.nodes.map((n) => [n.id, n.software]), [["AAAAAAAA", "0.12.0"], ["BBBBBBBB", "0.12.0"], ["CCCCCCCC", "0.9.0"]]);
  assert.equal(m.nodes[0].in_table, true, "in the table if any census says so");
  assert.equal(m.generated_at, 200);
  assert.equal(m.ipdb, "2026-12");
  assert.equal(m.truncated, true);
  // The newest census found 5 relays, 3 of them now listed: at least 2 did not answer.
  assert.equal(m.unreachable, 2);
  assert.equal(mergeCensuses([null, null]), null);
});

test("a relay that answers no census is not listed", () => {
  const before = census([node("AAAAAAAA", "0.12.0", 6), node("BBBBBBBB", "0.12.0", 6)]);
  const now = mergeCensuses([census([node("AAAAAAAA", "0.12.0", 6)], { unreachable: 1 })]);
  assert.equal(before.nodes.length, 2);
  assert.deepEqual(now.nodes.map((n) => n.id), ["AAAAAAAA"]);
  assert.equal(now.unreachable, 1);
  const empty = cleanCensus(emptyCensus(300));
  assert.deepEqual(empty.nodes, []);
  assert.equal(empty.generated_at, 300);
});

test("relays are counted per version, newest protocol and version first", () => {
  const v = byVersion([
    node("AAAAAAAA", "0.9.0", 5), node("BBBBBBBB", "0.12.0", 6), node("CCCCCCCC", "0.10.1", 5),
    node("DDDDDDDD", "0.12.0", 6), node("EEEEEEEE", null, 6),
  ]);
  assert.deepEqual(v, [
    { software: "0.12.0", protocol: 6, count: 2 },
    { software: "0.10.1", protocol: 5, count: 1 },
    { software: "0.9.0", protocol: 5, count: 1 },
  ]);
});

test("the map lights only the countries holding relays", () => {
  const m = mapLayers([{ code: "FR", count: 3 }, { code: "SG", count: 1 }]);
  assert.deepEqual(m.lit.map((l) => l.code), ["FR", "SG"]);
  assert.ok(m.lit[0].path.length > 0, "France has dots");
  assert.equal(m.lit[1].path, "", "Singapore is too small for a dot but keeps its marker");
  assert.equal(m.lit[1].relay.match(/h0/g).length, 5, "and its marker is drawn");
});

test("no country spans a whole row of the map (antimeridian rings)", () => {
  const { dots, anchors } = dotMap();
  for (const [code, pts] of dots) {
    const rows = new Map();
    for (const [px, py] of pts) rows.set(py, (rows.get(py) ?? 0) + 1);
    // 180 columns per row; Russia, the widest country, covers about 95 of them.
    for (const [py, n] of rows) assert.ok(n < 120, `${code} has ${n} dots on row ${py}`);
  }
  // Russia still reaches across the antimeridian: Chukotka sits east of -180+.
  assert.ok(dots.get("RU").some(([px]) => px < 50), "Chukotka is drawn");
  // Fiji straddles the antimeridian: its anchor sits at an edge.
  const fiji = anchors.get("FJ")[0];
  assert.ok(fiji < 20 || fiji > 1060, `Fiji at ${anchors.get("FJ")}`);
});

// The dots of a path, as [x, y] pairs.
const points = (d) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g)].map((r) => [Number(r[1]), Number(r[2])]);
const key = ([px, py]) => `${px} ${py}`;
const PITCH = MAP.width / (360 / MAP.step);
const onGrid = ([px, py]) => (px - PITCH / 2) % PITCH === 0 && (py - PITCH / 2) % PITCH === 0;
const PLUS = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]];
// The cells that touch a plus centred on [0, 0], side or corner.
const TOUCH = [];
for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) > 1 && Math.abs(dx) + Math.abs(dy) < 4) TOUCH.push([dx, dy]);

test("the land is a grid of dots, one pitch apart", () => {
  const { dots } = dotMap();
  assert.equal(PITCH, 6);
  for (const [code, pts] of dots) for (const p of pts) assert.ok(onGrid(p), `${code} ${p}`);
});

let out;
const site = async () => {
  if (out) return out;
  const previous = process.env.NETWORK_CENSUS;
  process.env.NETWORK_CENSUS = FIXTURE;
  try {
    out = await buildSite();
  } finally {
    if (previous === undefined) delete process.env.NETWORK_CENSUS;
    else process.env.NETWORK_CENSUS = previous;
  }
  return out;
};
const page = async (url) => readFile(join(await site(), url, "index.html"), "utf8");

for (const p of [
  { lang: "en", url: "/en/network/", alt: "/fr/reseau/", mismatch: "IP base: United States" },
  { lang: "fr", url: "/fr/reseau/", alt: "/en/network/", mismatch: "Base IP\u00a0: États-Unis" },
]) {
  test(`${p.url} lists the relays, links its translation and shows no address`, async () => {
    const html = await page(p.url);
    assert.match(html, new RegExp(`<html lang="${p.lang}"`));
    assert.ok(html.includes(`hreflang="${p.lang === "en" ? "fr" : "en"}" href="https://www.nakocorp.com${p.alt}"`));
    for (const id of ["AAAABBBB", "CCCCDDDD", "EEEEFFFF"]) assert.ok(html.includes(id), id);
    assert.ok(html.includes(p.mismatch), p.mismatch);
    assert.ok(html.includes('href="#country-FR"') && html.includes('id="country-FR"'));
    assert.ok(html.includes('data-generated="1795818646"'));
    assert.ok(html.includes(p.lang === "en" ? "protocol 5" : "protocole 5"), "each relay shows its protocol");
    assert.match(html, /class="net-versions">Versions/);
    assert.doesNotMatch(html, IPV4);
    assert.ok(!html.includes("2001:db8"));
  });

  test(`${p.url} names its table, its rows and its markers in words`, async () => {
    const html = await page(p.url);
    const main = html.slice(html.indexOf('<article class="net"'), html.indexOf("</article>"));
    assert.ok(main.includes(`<p class="eyebrow">// ${p.lang === "en" ? "network" : "réseau"}</p>`));
    assert.ok(main.includes('<table class="net-table" aria-labelledby="relays">'));
    assert.ok(main.includes('<th scope="row"><code class="net-id">AAAABBBB</code>'));
    const one = p.lang === "en" ? "France: 1 relay" : "France\u00a0: 1 relais";
    assert.match(main, new RegExp(`<desc id="net-map-desc">[^<]*${one}`), "the map's description names it");
    assert.ok(main.includes(`>${one}</a>`), "the list under the map links each country to its rows");
    assert.ok(main.includes(p.lang === "en" ? "census every hour" : "recensement toutes les heures"));
    // The relay outside the table is explained in the page, not in a tooltip.
    assert.ok(main.includes(p.lang === "en" ? "Not in the table: the relay answered as a seed" : "Hors de la table"));
    assert.ok(!main.includes("title="), "no explanation hidden in a tooltip");
    // An empty cell says so in words; no em dash stands in for it.
    assert.ok(main.includes(`<span class="net-muted">${p.lang === "en" ? "unknown" : "inconnu"}</span>`));
    assert.ok(!main.includes("\u2014"), "no em dash in the interface");
    assert.ok(!main.includes("net-ring") && !main.includes("net-dot"), "no pulse, no status LED");
    assert.ok(!main.includes("<section") || !/<section[^>]*aria-label/.test(main), "plain sections, no extra landmarks");
  });
}

test("map: land dots take the off-dot token, lit countries the route token; a relay marker is a plus of five dots on the map's grid", async () => {
  const css = await readFile("src/assets/blog/network.css", "utf8");
  assert.match(css, /\.net-land \{[^}]*stroke: var\(--dot-off\);/);
  assert.match(css, /\.net-lit \{[^}]*stroke: var\(--dot-route\);/);
  assert.match(css, /\.net-relay \{[^}]*stroke: var\(--dot-node\);/);
  const m = mapLayers([{ code: "FR", count: 3 }, { code: "DE", count: 1 }, { code: "SG", count: 1 }]);
  const land = new Set(points(m.land).map(key));
  const lit = new Set(m.lit.flatMap((k) => points(k.path).map(key)));
  for (const k of m.lit) {
    const relay = points(k.relay);
    const [cx, cy] = k.centre;
    assert.ok(onGrid(k.centre), `${k.code}: its centre ${k.centre} is a cell of the grid`);
    const plus = [[cx, cy], [cx - PITCH, cy], [cx + PITCH, cy], [cx, cy - PITCH], [cx, cy + PITCH]];
    assert.deepEqual(relay.map(key).sort(), plus.map(key).sort(), `${k.code}: a plus of five dots`);
    // Its cells hold nothing else, and no lit dot touches it (side or
    // corner): the plus reads as a shape, not as five more dots of its country.
    for (const p of plus) assert.ok(!land.has(key(p)) && !lit.has(key(p)), `${k.code}: ${p} drawn twice`);
    for (const [dx, dy] of TOUCH) assert.ok(!lit.has(key([cx + dx * PITCH, cy + dy * PITCH])), `${k.code}: a lit dot touches its relay`);
  }
  for (const lang of ["en", "fr"]) {
    const html = await page(lang === "en" ? "/en/network/" : "/fr/reseau/");
    for (const code of ["CA", "DE", "FR"]) {
      assert.match(html, new RegExp(`<path class="net-relay" data-country="${code}" d="(M\\d+ \\d+h0){5}"/?>`), `${lang} ${code}`);
    }
  }
});

// The rules of placement (lib/network.js), checked on what the build draws:
// `nodes` go through byCountry, the build's own order, then mapLayers.
const cellOfPt = ([px, py]) => [Math.floor(px / PITCH), Math.floor(py / PITCH)];
const ck = ([i, j]) => `${i} ${j}`;
const inRing = ([dx, dy]) => Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && Math.abs(dx) + Math.abs(dy) < 4;
const nodesOf = (spec) => Object.entries(spec).flatMap(([country, n]) => Array.from({ length: n }, () => ({ country })));
// A country's place, computed here on its own: its cell nearest the anchor's
// cell within 3 cells, else the anchor's cell.
function placeOf(code) {
  const { dots, anchors } = dotMap();
  const a = cellOfPt(anchors.get(code));
  const own = (dots.get(code) ?? []).map(cellOfPt);
  const d = (c) => Math.hypot(c[0] - a[0], c[1] - a[1]);
  const best = own.sort((x, y) => d(x) - d(y) || x[1] - y[1] || x[0] - y[0])[0];
  return best && d(best) <= 3 ? best : a;
}
function checkMap(spec) {
  const { dots } = dotMap();
  const countries = byCountry(nodesOf(spec));
  const m = mapLayers(countries);
  assert.equal(m.lit.length, countries.length, "every country drawn");
  const pluses = m.lit.filter((k) => k.relay);
  assert.equal(pluses.length, m.pluses);
  const plusAt = new Map(pluses.map((k) => [k.code, cellOfPt(k.centre)]));
  for (const k of pluses) {
    // A plus sits on its country's place and nowhere else.
    assert.deepEqual(plusAt.get(k.code), placeOf(k.code), `${k.code}: its plus is not on its place`);
    // Five dots, fewer only where the grid's edge cuts the plus (the edge
    // test below meets that case by name).
    const [i] = plusAt.get(k.code);
    assert.equal(points(k.relay).length, i === 0 || i === 179 ? 4 : 5, `${k.code}: a plus of five dots`);
  }
  // No two pluses share, overlap or touch; none puts a dot in another's ring.
  for (const a of pluses) {
    for (const b of pluses) {
      if (a === b) continue;
      const [ai, aj] = plusAt.get(a.code);
      for (const p of points(b.relay).map(cellOfPt)) assert.ok(!inRing([p[0] - ai, p[1] - aj]), `${b.code}'s plus touches ${a.code}'s`);
    }
  }
  // Every country is stood for by a plus within SHARE_REACH of its place.
  for (const k of m.lit) {
    assert.ok(plusAt.has(k.by), `${k.code}: stood for by ${k.by}, which has no plus`);
    const d = Math.hypot(...plusAt.get(k.by).map((v, n) => v - placeOf(k.code)[n]));
    assert.ok(d <= SHARE_REACH + 1e-9, `${k.code}: ${d.toFixed(2)} cells from the plus that stands for it`);
    assert.ok(Math.abs(d - k.distance) < 1e-9);
  }
  // A ring takes no lit dot but the last one of a country it does not
  // stand for; a country loses all its dots only to its own plus.
  for (const k of m.lit) {
    const mine = points(k.path).map(cellOfPt);
    for (const q of pluses) {
      const [qi, qj] = plusAt.get(q.code);
      const inside = mine.filter(([i, j]) => inRing([i - qi, j - qj]));
      if (!inside.length) continue;
      assert.notEqual(q.code, k.by, `${k.code}: a lit dot in the ring of the plus that stands for it`);
      assert.equal(mine.length, 1, `${k.code}: ${q.code}'s ring left it more than its last dot`);
    }
    const cells = (dots.get(k.code) ?? []).map(cellOfPt);
    if (cells.length && !mine.length) {
      const [qi, qj] = plusAt.get(k.by);
      const plusCells = new Set(pluses.flatMap((q) => points(q.relay).map(cellOfPt).map(ck)));
      for (const c of cells) assert.ok(plusCells.has(ck(c)) || inRing([c[0] - qi, c[1] - qj]), `${k.code}: lost ${c} to a plus that does not stand for it`);
    }
  }
  // The same census, its nodes in another order, draws the same map.
  const reversed = mapLayers(byCountry(nodesOf(spec).reverse()));
  assert.deepEqual(reversed, m, "another order of nodes, another map");
  return m;
}
const one = (codes) => Object.fromEntries(codes.map((c) => [c, 1]));
const EUROPE = ["FR", "DE", "NL", "BE", "LU", "CH", "AT", "CZ", "IE", "GB", "ES", "PT", "IT", "PL", "DK", "SE", "NO", "FI"];
const WIDE = [...EUROPE, "US", "CA", "MX", "BR", "AR", "CL", "CO", "PE", "ZA", "NG", "KE", "EG", "MA", "TR", "IL", "SA", "AE", "IN", "PK", "CN", "JP", "KR", "TW", "SG", "ID", "AU", "NZ", "RU"];

test("the fixture's census: each relay's plus on its own country, at its anchor's nearest cell", () => {
  const m = checkMap({ FR: 1, CA: 1, DE: 1 });
  assert.deepEqual(m.lit.filter((k) => k.relay).map((k) => k.code), ["CA", "DE", "FR"]);
});

test("the 18 European countries, one relay each: one plus where countries are close, each on its own place", () => {
  const m = checkMap(one(EUROPE));
  // France's plus is never drawn overseas: France is stood for in Europe.
  const fr = m.lit.find((k) => k.code === "FR");
  assert.ok(fr.distance <= SHARE_REACH);
  assert.ok(m.pluses < EUROPE.length, "close neighbours share");
});

test("France with fewer relays than its neighbours: still stood for in Europe, never in French Guiana", () => {
  const m = checkMap({ DE: 3, BE: 2, CH: 2, ES: 2, IT: 2, FR: 1, LU: 1, NL: 1 });
  const fr = m.lit.find((k) => k.code === "FR");
  const at = cellOfPt(m.lit.find((k) => k.code === fr.by).centre);
  assert.ok(at[0] > 80 && at[1] < 30, `France stood for by a plus at ${at}`);
});

test(`${WIDE.length} countries across the world, and every anchored country at once`, () => {
  assert.equal(WIDE.length, 46);
  checkMap(one(WIDE));
  const { anchors } = dotMap();
  const m = checkMap(one([...anchors.keys()]));
  assert.equal(m.missing.length, 0);
});

test("the bounds the rules imply: a place is at most 3 cells from its anchor, a plus at most sqrt(17) cells from what it stands for", () => {
  assert.equal(PLACE_REACH, 3);
  assert.equal(SHARE_REACH, Math.sqrt(17));
});

test("a country the map cannot draw is named, never a failed build", () => {
  const m = mapLayers(byCountry(nodesOf({ FR: 1, GI: 1 })));
  assert.deepEqual(m.missing, ["GI"]);
  assert.deepEqual(m.lit.map((k) => k.code), ["FR"]);
  const { missing } = placeRelays([{ code: "ZZ" }]);
  assert.deepEqual(missing, ["ZZ"]);
});

test("nothing wraps across the map's west and east edges: a plus or ring at column 0 or 179 never touches the other side", () => {
  // What the placement reads and clears around a cell, at both edges and on
  // every row: never a cell on the opposite edge, never another row's cell
  // through the edge.
  for (let j = 0; j < 71; j++) {
    for (const i of [0, 1, 178, 179]) {
      for (const which of ["plus", "ring"]) {
        for (const [ci, cj] of gridCells([i, j], which)) {
          assert.ok(Math.abs(ci - i) <= 2 && Math.abs(cj - j) <= 2, `${which} at [${i}, ${j}] reaches [${ci}, ${cj}]`);
        }
      }
    }
  }
  // Fiji and Wallis and Futuna, alone, have their place on column 0: four
  // dots, the west arm cut by the edge and drawn nowhere else.
  for (const code of ["FJ", "WF"]) {
    const m = mapLayers([{ code, count: 1 }]);
    const relay = points(m.lit[0].relay);
    assert.equal(relay.length, 4, `${code}: four dots`);
    for (const [px] of relay) assert.ok(px < 12, `${code}: a dot of its plus at x ${px}`);
  }
});

test("map: no mascot, no plate, no pulse, no status light; the table and its words are unchanged", async () => {
  const before = JSON.parse(await readFile(BEFORE, "utf8"));
  const css = await readFile("src/assets/blog/network.css", "utf8");
  // A data map tells no story: nothing on it moves or fades by itself.
  assert.doesNotMatch(css, /@keyframes|animation|net-scan|opacity/);
  for (const [lang, url] of [["en", "/en/network/"], ["fr", "/fr/reseau/"]]) {
    const html = await page(url);
    const main = html.slice(html.indexOf('<article class="net"'), html.indexOf("</article>"));
    assert.doesNotMatch(main, /<[^>]*class="[^"]*\b(sky-)?mascot\b|\/mascot\/|Blanche/, `${lang}: no mascot`);
    assert.doesNotMatch(main, /plate/, `${lang}: no plate`);
    assert.doesNotMatch(main, /sky-figure/, `${lang}: a data map, not a scene`);
    assert.doesNotMatch(main, /net-ring|net-dot|net-scan|net-pulse/, `${lang}: no pulse, no status light`);
    const table = main.slice(main.indexOf('<div class="net-table-wrap"'), main.indexOf("</table>") + "</table>".length);
    assert.equal(table, before[lang].table.replace(...TABLE_CHANGED), `${lang}: the table`);
    const words = main.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    let expected = before[lang].words;
    for (const [from, to] of WORDS_CHANGED[lang]) {
      assert.ok(expected.includes(from), `${lang}: ${from}`);
      expected = expected.replace(from, to);
    }
    assert.equal(words, expected, `${lang}: the words`);
  }
});

test("/network/nodes.json republishes the validated census", async () => {
  const json = JSON.parse(await readFile(join(await site(), "network/nodes.json"), "utf8"));
  assert.equal(json.schema, 1);
  assert.equal(json.nodes.length, 3);
  assert.doesNotMatch(JSON.stringify(json), IPV4);
});

test("the network pages are in the sitemap and the nav", async () => {
  const xml = await readFile(join(await site(), "sitemap.xml"), "utf8");
  assert.ok(xml.includes("<loc>https://www.nakocorp.com/en/network/</loc>"));
  assert.ok(xml.includes("<loc>https://www.nakocorp.com/fr/reseau/</loc>"));
  const blog = await readFile(join(await site(), "fr/blog/index.html"), "utf8");
  assert.ok(blog.includes('href="/fr/reseau/"'));
});

test("without a census the page says so and publishes no JSON", async () => {
  const previous = process.env.NETWORK_CENSUS;
  process.env.NETWORK_CENSUS = "tests/fixtures/missing.json";
  let dir;
  try {
    dir = await buildSite();
  } finally {
    if (previous === undefined) delete process.env.NETWORK_CENSUS;
    else process.env.NETWORK_CENSUS = previous;
  }
  const html = await readFile(join(dir, "en/network/index.html"), "utf8");
  assert.ok(html.includes("No census yet"));
  assert.ok(html.includes("The list appears here after the first census."));
  assert.ok(!html.includes('href="/network/nodes.json"'), "no link to a file that is not written");
  await assert.rejects(readFile(join(dir, "network/nodes.json"), "utf8"));
});

test("a relay in a country the map cannot draw: the build warns naming it, and the page says it in both languages", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const census = await fixture();
  census.nodes = [
    ...census.nodes,
    { ...census.nodes[0], id: "GGGGHHHH", country: "GI", ip_country: "GI" },
    { ...census.nodes[0], id: "JJJJKKKK", country: "SJ", ip_country: "SJ" },
  ];
  const file = join(await mkdtemp(join(tmpdir(), "nakocorp-census-")), "nodes.json");
  await writeFile(file, JSON.stringify(census));
  const previous = process.env.NETWORK_CENSUS;
  const warn = console.warn;
  const warned = [];
  process.env.NETWORK_CENSUS = file;
  console.warn = (...args) => warned.push(args.join(" "));
  let dir;
  try {
    dir = await buildSite();
  } finally {
    console.warn = warn;
    if (previous === undefined) delete process.env.NETWORK_CENSUS;
    else process.env.NETWORK_CENSUS = previous;
  }
  assert.ok(warned.some((w) => w.includes("[network]") && w.includes("GI") && w.includes("SJ")), `warned: ${warned.join(" | ")}`);
  const en = await readFile(join(dir, "en/network/index.html"), "utf8");
  const fr = await readFile(join(dir, "fr/reseau/index.html"), "utf8");
  // Each name escaped once: an ampersand reaches the page as &amp;, never as
  // the text "&amp;".
  assert.ok(en.includes('<span class="net-missing">Not on the map, but in the list and the table: Gibraltar, Svalbard &amp; Jan Mayen.</span>'), "en");
  assert.ok(!en.includes("&amp;amp;"));
  assert.ok(fr.includes('<span class="net-missing">Pas sur la carte, mais dans la liste et le tableau : Gibraltar, Svalbard et Jan Mayen.</span>'), "fr");
  assert.ok(en.includes('href="#country-GI"'), "listed under the map");
  // Without such a country the sentence is not there.
  assert.ok(!(await page("/en/network/")).includes("net-missing"));
});

test("the caption opens on the plus, and says a country with relays may show nothing of its own", async () => {
  for (const [url, first, idea] of [
    ["/en/network/", "A plus of five dots marks relays.", "a country that holds relays may show neither a plus nor a lit dot of its own"],
    ["/fr/reseau/", "Une croix de cinq points marque des relais.", "un pays qui héberge des relais peut donc n’avoir ni croix ni point allumé"],
  ]) {
    const html = await page(url);
    const caption = html.slice(html.indexOf("<figcaption>"), html.indexOf("</figcaption>"));
    const legend = [...caption.matchAll(/<span>([^<]*)<\/span>/g)].map((m) => m[1]).find((t) => t.includes(first.slice(0, 12)));
    assert.ok(legend, `${url}: no caption sentence opens on the plus`);
    assert.ok(legend.startsWith(first), `${url}: the caption opens on ${legend.slice(0, 40)}`);
    assert.ok(legend.includes(idea), `${url}: a country with relays may show nothing`);
    // The list is above the caption: the words never say it is below.
    assert.ok(html.indexOf('class="net-places"') < html.indexOf("<figcaption>"));
    assert.doesNotMatch(caption, /below|ci-dessous/);
  }
});

test("the version a relay reports takes only the characters a version needs", () => {
  for (const ok of ["0.17.0", "0.7.0", "0.12.0", "1.0.0-rc.1", "1.2.3+build.5", "v2.0"]) assert.equal(cleanVersion(ok), ok);
  for (const bad of [
    '<img src=x onerror=alert(1)>',
    '"><script>alert(1)</script>',
    "1.0 beta",
    "1.0&amp;",
    "a'b",
    "-1.0",
    "",
    null,
    42,
    "198.51.100.7",
    "2001:db8::1",
  ]) assert.equal(cleanVersion(bad), null, String(bad));
  const c = cleanCensus({
    schema: 1, generated_at: 100, ipdb: null, truncated: false, unreachable: 0,
    nodes: [node("AAAAAAAA", '"><script>alert(1)</script>', 5), node("BBBBBBBB", "0.17.0", 5)],
  });
  assert.deepEqual(c.nodes.map((n) => n.software), [null, "0.17.0"]);
});

test("markup in what a relay reports never reaches the network pages", async () => {
  const payloads = ['<img src=x onerror=alert(1)>', '"><script>alert(1)</script>'];
  const dir = await mkdtemp(join(tmpdir(), "nakocorp-census-"));
  const file = join(dir, "nodes.json");
  const raw = await fixture();
  raw.nodes = [
    ...payloads.map((p, i) => node(`AAAAAAA${"ABC"[i]}`, p, 5, { as_name: p, country: "FR", in_table: true })),
    node("CCCCCCCC", "0.17.0", 5, { as_name: "<b>x</b>" }),
  ];
  await writeFile(file, JSON.stringify(raw));
  const previous = process.env.NETWORK_CENSUS;
  process.env.NETWORK_CENSUS = file;
  let built;
  try {
    built = await buildSite();
  } finally {
    if (previous === undefined) delete process.env.NETWORK_CENSUS;
    else process.env.NETWORK_CENSUS = previous;
  }
  for (const url of ["en/network", "fr/reseau"]) {
    const html = await readFile(join(built, url, "index.html"), "utf8");
    const main = html.slice(html.indexOf('<article class="net"'), html.indexOf("</article>"));
    assert.ok(main.includes('class="net-versions"'), "the versions are still summarised");
    assert.ok(main.includes("0.17.0"));
    assert.doesNotMatch(main, /<img/i, url);
    assert.doesNotMatch(main, /<script/i, url);
    // A name that is kept shows as text; no tag or attribute is opened by it.
    assert.doesNotMatch(main, /<[^>]*onerror/i, url);
    assert.doesNotMatch(main, /<[^>]*alert\(1\)/i, url);
    assert.ok(!main.includes("<b>x</b>"), `${url}: a name is text, not markup`);
    assert.ok(main.includes("&lt;b&gt;x&lt;/b&gt;"), `${url}: a name that is kept is escaped`);
  }
  const json = JSON.parse(await readFile(join(built, "network/nodes.json"), "utf8"));
  assert.deepEqual(json.nodes.map((n) => n.software), [null, null, "0.17.0"]);
});
