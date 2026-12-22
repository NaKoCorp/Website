import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildSite } from "./helpers/build.js";
import {
  byCountry,
  byVersion,
  cleanCensus,
  dotMap,
  cleanText,
  emptyCensus,
  formatUptime,
  mapLayers,
  mergeCensuses,
  operatorCount,
  placeRelays,
  MAP,
  RELAY_REACH,
} from "../lib/network.js";

const FIXTURE = "tests/fixtures/census.json";
// The relay table and every word of the page, as they were before the map
// took the dot grid: the map changes its drawing, not its words, but for the
// changes listed in WORDS_CHANGED.
const BEFORE = "tests/fixtures/network-page.json";
// The words the map meant to change, and nothing else: the count boxes left
// the map (each count is in the list of countries under it and in the table),
// and the caption names the plus and says where the counts are. Words are
// compared with each run of white space, a no-break space included, read as
// one space.
const WORDS_CHANGED = {
  en: [
    [". 1 1 1 ", ". "],
    ["A lit country holds at least one relay; the number counts them.", "A lit country holds at least one relay; a plus of five dots marks it. The list below counts them."],
  ],
  fr: [
    [". 1 1 1 ", ". "],
    ["Un pays allumé héberge au moins un relais ; le nombre les compte.", "Un pays allumé héberge au moins un relais ; une croix de cinq points le marque. La liste ci-dessous les compte."],
  ],
};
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
  // Fiji straddles the antimeridian: its marker sits at the right edge.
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
    const [cx, cy] = k.anchor;
    assert.ok(onGrid(k.anchor), `${k.code}: its centre ${k.anchor} is a cell of the grid`);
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

// The rules of placement, for any census (lib/network.js): each plus on a
// cell of its own country, or within RELAY_REACH of the cell it preferred;
// no two pluses sharing, overlapping or touching; every lit country keeping
// something of its own; every country placed.
function checkPlacement(codes) {
  const { dots, anchors } = dotMap();
  const cellOf = ([px, py]) => `${Math.floor(px / PITCH)} ${Math.floor(py / PITCH)}`;
  const owner = new Map();
  for (const [code, pts] of dots) for (const p of pts) owner.set(cellOf(p), code);
  const countries = codes.map((code) => ({ code, count: 1 }));
  const { placed } = placeRelays(countries);
  const m = mapLayers(countries);
  assert.equal(placed.length, codes.length, "every country placed");
  const reach = RELAY_REACH(codes.length);
  let moved = 0;
  for (const p of placed) {
    const d = Math.hypot(p.cell[0] - p.preferred[0], p.cell[1] - p.preferred[1]);
    assert.equal(p.own, owner.get(`${p.cell[0]} ${p.cell[1]}`) === p.code);
    if (!p.own) assert.ok(d <= reach, `${p.code}: ${d.toFixed(1)} cells from its place, more than ${reach.toFixed(1)}`);
    // The preferred cell is the country's own cell nearest its anchor.
    const anchor = anchors.get(p.code).map((v) => Math.floor(v / PITCH));
    const own = (dots.get(p.code) ?? []).map((q) => q.map((v) => Math.floor(v / PITCH)));
    const best = own.length ? Math.min(...own.map(([i, j]) => (i - anchor[0]) ** 2 + (j - anchor[1]) ** 2)) : 0;
    assert.equal((p.preferred[0] - anchor[0]) ** 2 + (p.preferred[1] - anchor[1]) ** 2, best, `${p.code}: preferred cell`);
    if (p.cell[0] !== p.preferred[0] || p.cell[1] !== p.preferred[1]) moved++;
  }
  // No two pluses share a cell, overlap or touch.
  const cells = new Map();
  placed.forEach((p, n) => {
    for (const [dx, dy] of PLUS) {
      const [i, j] = [p.cell[0] + dx, p.cell[1] + dy];
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const other = cells.get(`${i + ox} ${j + oy}`);
          assert.ok(other === undefined || other === n, `${p.code} touches ${placed[other]?.code}`);
        }
      }
    }
    for (const [dx, dy] of PLUS) cells.set(`${p.cell[0] + dx} ${p.cell[1] + dy}`, n);
  });
  // Every lit country shows something of its own: a lit dot, or its plus on
  // one of its cells (or it has no cell at all on the grid).
  m.lit.forEach((k, n) => {
    const has = points(k.path).length > 0 || placed[n].own || !(dots.get(k.code) ?? []).length;
    assert.ok(has, `${k.code} shows nothing of its own`);
  });
  return { placed, moved, reach };
}

test("a dense European census: every plus near its own country, none touching, every country still lit", () => {
  const codes = ["FR", "DE", "NL", "BE", "LU", "CH", "AT", "CZ", "IE", "GB", "ES", "PT", "IT", "PL", "DK", "SE", "NO", "FI"];
  const { placed } = checkPlacement(codes);
  // What the map shows for this census, as a record of the rule's effect.
  const far = Math.max(...placed.map((p) => Math.hypot(p.cell[0] - p.preferred[0], p.cell[1] - p.preferred[1])));
  assert.ok(far <= 6, `the farthest plus is ${far.toFixed(1)} cells from its place`);
});

test("every anchored country lit at once: the placement ends, places all, and keeps every rule", () => {
  const { anchors } = dotMap();
  const { placed } = checkPlacement([...anchors.keys()]);
  assert.equal(placed.length, anchors.size);
  // Deterministic: the same census draws the same map.
  const again = placeRelays([...anchors.keys()].map((code) => ({ code })));
  assert.deepEqual(again.placed.map((p) => p.cell), placed.map((p) => p.cell));
});

test("the fixture's relays sit on their own countries, at their anchors' nearest cell", () => {
  const { placed } = placeRelays([{ code: "CA" }, { code: "DE" }, { code: "FR" }]);
  for (const p of placed) {
    assert.ok(p.own, `${p.code} on its own country`);
    assert.ok(Math.hypot(p.cell[0] - p.preferred[0], p.cell[1] - p.preferred[1]) <= 2, `${p.code} near its place`);
  }
});

test("a country unknown to the map is refused by name", () => {
  assert.throws(() => placeRelays([{ code: "ZZ" }]), /ZZ/);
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
    assert.equal(table, before[lang].table, `${lang}: the table`);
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
