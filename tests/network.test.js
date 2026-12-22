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
  spreadMarkers,
  MAP,
  MARKER_GAP,
} from "../lib/network.js";

const FIXTURE = "tests/fixtures/census.json";
// The relay table and every word of the page, as they were before the map
// took the dot grid: the map changes its drawing, never its words.
const BEFORE = "tests/fixtures/network-page.json";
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

test("close markers are pushed apart, far ones stay", () => {
  const [a, b, c] = spreadMarkers([[500, 100], [510, 100], [100, 100]]);
  assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) >= MARKER_GAP - 0.1);
  assert.deepEqual(c, [100, 100]);
});

// The dots of a path, as [x, y] pairs.
const points = (d) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g)].map((r) => [Number(r[1]), Number(r[2])]);
const key = ([px, py]) => `${px} ${py}`;
const PITCH = MAP.width / (360 / MAP.step);
const onGrid = ([px, py]) => (px - PITCH / 2) % PITCH === 0 && (py - PITCH / 2) % PITCH === 0;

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
    assert.ok(main.includes(`aria-label="${one}"`), one);
    assert.ok(main.includes(`>${one}</a>`), "the narrow-map list links the same countries");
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
    // Its cells hold nothing else, and the 5 x 5 square around it holds no
    // lit dot: the plus reads as a shape, not as five more dots of its country.
    for (const p of plus) assert.ok(!land.has(key(p)) && !lit.has(key(p)), `${k.code}: ${p} drawn twice`);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) assert.ok(!lit.has(key([cx + dx * PITCH, cy + dy * PITCH])), `${k.code}: a lit dot beside its relay`);
    }
  }
  for (const lang of ["en", "fr"]) {
    const html = await page(lang === "en" ? "/en/network/" : "/fr/reseau/");
    for (const code of ["CA", "DE", "FR"]) {
      assert.match(html, new RegExp(`<path class="net-relay" data-country="${code}" d="(M\\d+ \\d+h0){5}"/?>`), `${lang} ${code}`);
    }
  }
});

test("two relays that would share a cell are drawn apart, each on a cell of its own", () => {
  const same = [[540, 120], [540, 120], [541, 121]];
  const cells = placeRelays(same);
  assert.equal(new Set(cells.map(key)).size, 3, "three cells");
  for (const c of cells) assert.ok(onGrid(c), `${c} is on the grid`);
  // Far enough apart that two pluses and their clear rings never touch.
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const d = Math.max(Math.abs(cells[i][0] - cells[j][0]), Math.abs(cells[i][1] - cells[j][1]));
      assert.ok(d >= 5 * PITCH, `${cells[i]} and ${cells[j]} are ${d / PITCH} cells apart`);
    }
  }
  // Near an edge too: the spread keeps them inside the map.
  for (const [px, py] of placeRelays([[MAP.width - 2, 4], [MAP.width - 2, 4]])) {
    assert.ok(px - PITCH > 0 && px + PITCH < MAP.width && py - PITCH > 0 && py + PITCH < MAP.height, `${px} ${py}`);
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
    assert.equal(table, before[lang].table, `${lang}: the table`);
    const words = main.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    assert.equal(words, before[lang].words, `${lang}: the words`);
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
