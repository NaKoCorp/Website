import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import nunjucks from "nunjucks";

// The documentation figures (src/_includes/docs/figures), rendered as the
// docsBody filter renders them: one template, `{ lang }`.
const env = new nunjucks.Environment(new nunjucks.FileSystemLoader("src/_includes"), { autoescape: true });
const render = (name, lang) => env.render(`docs/figures/${name}.njk`, { lang });

const ANIMATED = ["docs-route", "sync-cycle", "link-device", "dht-replication", "wake-path", "release-verify"];
const STILL = ["concepts-map", "by-hand", "relay-in-the-network", "deploy-topologies", "trust-boundaries", "crates-map"];
const css = readFileSync("src/assets/docs/docs.css", "utf8");

const inner = (html, tag) => new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(html)?.[1].trim() ?? "";

for (const name of [...ANIMATED, ...STILL]) {
  test(`${name}: an inline SVG with a title and a description in each language`, () => {
    const en = render(name, "en");
    const fr = render(name, "fr");
    for (const html of [en, fr]) {
      assert.match(html, /<svg[^>]* class="diagram[ "]/);
      assert.match(html, /role="img"/);
      assert.ok(inner(html, "title"), "empty <title>");
      assert.ok(inner(html, "desc"), "empty <desc>");
      // Inlined into Markdown: a blank line would end the HTML block.
      assert.doesNotMatch(html, /\n[ \t]*\n/, "blank line in the figure");
    }
    assert.notEqual(inner(en, "title"), inner(fr, "title"));
    assert.notEqual(inner(en, "desc"), inner(fr, "desc"));
  });

  test(`${name}: every id is prefixed with the figure name and every reference resolves`, () => {
    const html = render(name, "en");
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(ids.length >= 2);
    // relay-in-the-network includes the blog diagram of the same name.
    for (const id of ids) assert.ok(id.startsWith(`${name}-`), `id ${id}`);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], "repeated id");
    // docs-render names the figure after `${name}-title`.
    assert.ok(ids.includes(`${name}-title`));
    for (const [, refs] of html.matchAll(/aria-labelledby="([^"]+)"/g)) {
      for (const ref of refs.split(" ")) assert.ok(ids.includes(ref), `aria-labelledby ${ref}`);
    }
    for (const [, ref] of html.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(ref), `url(#${ref})`);
  });
}

for (const name of ANIMATED) {
  test(`${name}: animated, once, within six seconds`, () => {
    const html = render(name, "en");
    assert.match(html, /<svg[^>]* class="[^"]*\bdocs-anim\b/);
    assert.match(html, /class="[^"]*\ba-(in|tok)\b/, "no animated part");
    // Each part starts at --d and lasts at most 1.2s.
    const delays = [...html.matchAll(/--d:\s*([\d.]+)s/g)].map((m) => Number(m[1]));
    assert.ok(delays.length > 0);
    assert.ok(Math.max(...delays) + 1.2 <= 6, `last part starts at ${Math.max(...delays)}s`);
    const times = [...html.matchAll(/--t:\s*([\d.]+)s/g)].map((m) => Number(m[1]));
    assert.ok(times.every((x) => x <= 1.2), `a token runs ${Math.max(...times)}s`);
    // A step is visible by default (its final state): nothing hides it.
    for (const [tag] of html.matchAll(/<[^>]*class="[^"]*\ba-in\b[^>]*>/g)) {
      assert.doesNotMatch(tag, /opacity|display|visibility/, tag);
    }
    // A token is hidden by default: it only exists while it moves.
    for (const [tag] of html.matchAll(/<[^>]*class="[^"]*\ba-tok\b[^>]*>/g)) assert.match(tag, /opacity="0"/);
  });
}

// Every figure in a page comes twice: the wide drawing, and a portrait one
// (.diagram-narrow, 360 wide) that docs.css shows instead in a column under
// 600px, so no figure scrolls sideways on a phone or a tablet. docs-route is the home's figure,
// drawn for its own column: it fits a phone as it is.
const NARROW = [...ANIMATED, ...STILL].filter((name) => name !== "docs-route");
const svgs = (html) => [...html.matchAll(/<svg [\s\S]*?<\/svg>/g)].map((m) => m[0]);

for (const name of NARROW) {
  test(`${name}: a wide and a portrait drawing, titled in both languages`, () => {
    const titles = {};
    for (const lang of ["en", "fr"]) {
      const [wide, narrow, ...rest] = svgs(render(name, lang));
      assert.equal(rest.length, 0, "more than two drawings");
      assert.ok(narrow, "no portrait drawing");
      assert.match(wide, /^<svg class="diagram\b(?![^"]*diagram-narrow)[^"]*" viewBox="0 0 720 /);
      assert.match(narrow, /^<svg class="[^"]*\bdiagram-narrow\b[^"]*" viewBox="0 0 360 /);
      assert.match(narrow, new RegExp(`aria-labelledby="${name}-n-title ${name}-n-desc"`));
      // Its ids are its own (-n-), so both drawings live in one page.
      for (const [, id] of narrow.matchAll(/ id="([^"]+)"/g)) assert.ok(id.startsWith(`${name}-n-`), `id ${id}`);
      for (const [, id] of wide.matchAll(/ id="([^"]+)"/g)) assert.ok(!id.startsWith(`${name}-n-`), `id ${id}`);
      // The same figure: same title and description in both drawings.
      assert.equal(inner(narrow, "title"), inner(wide, "title"));
      assert.equal(inner(narrow, "desc"), inner(wide, "desc"));
      assert.ok(inner(narrow, "title") && inner(narrow, "desc"));
      // Animated in both, or still in both.
      assert.equal(/\bdocs-anim\b/.test(narrow), ANIMATED.includes(name));
      if (ANIMATED.includes(name)) assert.match(narrow, /class="[^"]*\ba-(in|tok)\b/);
      titles[lang] = inner(narrow, "title");
    }
    assert.notEqual(titles.en, titles.fr);
  });
}

test("in a column under 600px the portrait drawing replaces the wide one, and no figure scrolls", () => {
  // By the column's width (a container), not the viewport's: on a tablet
  // the column beside the section tree is narrow too.
  assert.match(css, /\.docs-main \{[^}]*container: docs-main \/ inline-size;/);
  const narrow = /@container docs-main \(max-width: 599px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  assert.match(narrow, /\.docs-figure:has\(> \.diagram-narrow\) > \.diagram:not\(\.diagram-narrow\) \{ display: none; \}/);
  assert.match(narrow, /\.prose \.docs-figure > \.diagram-narrow \{ display: block;/);
  // No minimum width that would make a figure scroll, and no edge fade.
  assert.match(css, /\.prose \.docs-figure > \.diagram \{ min-width: 0; \}/);
  assert.doesNotMatch(css, /docs-figure[^{]*\{[^}]*min-width: [1-9]/);
  assert.doesNotMatch(css, /\.docs-figure[^{]*\{[^}]*mask-image: linear-gradient/);
});

for (const name of STILL) {
  test(`${name}: still`, () => {
    assert.doesNotMatch(render(name, "en"), /docs-anim/);
  });
}

test("the figure animations play under .is-revealed, only where motion is welcome", () => {
  for (const part of ["a-in", "a-tok"]) {
    const rule = new RegExp(`\\.is-revealed \\.docs-anim[^{]*\\.${part}[^{]*\\{[^}]*animation:`);
    assert.match(css, rule, `${part} is not keyed off .is-revealed`);
  }
  for (const kf of ["docs-in", "docs-tok", "docs-tok-via"]) {
    const body = new RegExp(`@keyframes ${kf} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1];
    assert.ok(body, `@keyframes ${kf}`);
    // Only transform and opacity move.
    for (const [, prop] of body.matchAll(/([a-z-]+)\s*:/g)) assert.ok(["transform", "opacity"].includes(prop), `${kf}: ${prop}`);
  }
  // No animation of the figures outside .is-revealed, and none that loops.
  for (const [rule] of css.matchAll(/[^{}]*\.a-(?:in|tok)[^{}]*\{[^}]*animation(?:-name)?:[^}]*\}/g)) {
    if (/animation: none/.test(rule)) continue;
    assert.match(rule, /\.is-revealed/, rule);
    assert.doesNotMatch(rule, /infinite/, rule);
  }
  // The animations are declared inside the no-preference query, so under
  // reduced motion there is nothing to undo: the figure is drawn as it ends.
  const welcome = [...css.matchAll(/@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  for (const part of ["a-in", "a-tok"]) assert.match(welcome, new RegExp(`\\.is-revealed \\.docs-anim \\.${part} \\{\\s*animation:`), part);
  // Steps held for the reveal (with scripts) only outside reduced motion.
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.docs-wait \.docs-figure:not\(\.is-revealed\) \.docs-anim \.a-in \{ opacity: 0; \}/);
});

// A relay, a phone, a travelled route and the message have one colour each,
// in a diagram as in a sky (design/DESIGN.md, Dots): dot-node, dot-route,
// dot-route, dot-lit. A route through relays used to take the internet
// transport colour; no diagram shows a transport now, so none takes it.
test("diagrams and figures draw relays, phones, routes and messages in the sky's colours", () => {
  const files = ["src/_includes/diagrams", "src/_includes/docs/figures"].flatMap((dir) =>
    readdirSync(dir, { recursive: true }).map((f) => `${dir}/${f}`).filter((f) => f.endsWith(".njk")),
  );
  for (const file of [...files, "src/_includes/home.njk"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /var\(--transport-(net|ble|wifi|lora)\)/, file);
  }
  for (const [name, tokens] of Object.entries({
    "docs-route": ["dot-node", "dot-route", "dot-lit"],
    "sync-cycle": ["dot-node", "dot-route", "dot-lit"],
    "dht-replication": ["dot-node", "dot-route", "dot-lit"],
    "wake-path": ["dot-node", "dot-route", "dot-lit"],
    "relay-in-the-network": ["dot-node", "dot-route"],
  })) {
    const html = render(name, "en");
    for (const token of tokens) assert.match(html, new RegExp(`var\\(--${token}\\)`), `${name}: ${token}`);
  }
});

// A thing takes the colour its article's cover gives it: a receipt, a wake-up
// or a sealed token is a message, a key a pictogram, Apple's push service a
// provider. The accent draws none of them, nor a relay, a phone or a route:
// in these drawings everything has a sky colour, so the accent is gone.
test("receipts, keys, wake-ups and providers take their cover's colour, never the accent", () => {
  const svgOf = (src, id) => src.match(new RegExp(`<svg\\b(?:(?!</svg>)[\\s\\S])*?<title id="${id}"[\\s\\S]*?</svg>`))[0];
  const home = readFileSync("src/_includes/home.njk", "utf8");
  const drawings = {
    "two-views": "src/_includes/diagrams/see-where-it-went/two-views.njk",
    "wake-path (article)": "src/_includes/diagrams/push-without-apple/wake-path.njk",
    "wake-path (docs)": "src/_includes/docs/figures/wake-path.njk",
    "receipt-erases": "src/_includes/diagrams/delivered-once/receipt-erases.njk",
    "key-tree": "src/_includes/diagrams/key-not-phone-number/key-tree.njk",
    "device-linking": "src/_includes/diagrams/key-not-phone-number/device-linking.njk",
    "relay-view": "src/_includes/diagrams/trust-no-node/relay-view.njk",
    "daily-mailbox": "src/_includes/diagrams/hiding-metadata/daily-mailbox.njk",
    "sealed-token": "src/_includes/diagrams/push-without-apple/sealed-token.njk",
    "link-device": "src/_includes/docs/figures/link-device.njk",
    "trust-boundaries": "src/_includes/docs/figures/trust-boundaries.njk",
  };
  const sources = Object.fromEntries(Object.entries(drawings).map(([k, f]) => [k, readFileSync(f, "utf8")]));
  sources["home: receipt"] = svgOf(home, "rc-title");
  sources["home: identity tree"] = svgOf(home, "id-title");
  for (const [name, src] of Object.entries(sources)) {
    assert.doesNotMatch(src, /var\(--(accent|purple|brand)\)/, `${name}: draws a thing in the accent`);
  }
  assert.match(sources["wake-path (article)"], /stroke="var\(--dot-ahead\)"/, "wake-path: APNs is a provider's outline");
  assert.match(sources["wake-path (docs)"], /stroke="var\(--dot-ahead\)"/, "wake-path: APNs is a provider's outline");
  assert.match(sources["key-tree"], /fill="var\(--dot-node\)"/, "key-tree: the root key is a key");
  assert.match(sources["home: identity tree"], /fill="var\(--dot-node\)"/, "identity tree: the root key is a key");
});

// A neutral box in a drawing that holds a relay or a message steps back: its
// outline is a hairline token, never the text colour, which on Ink is the
// relay's colour and on Paper the message's.
test("a neutral box beside a relay or a message is outlined in a hairline, not the text colour", () => {
  for (const file of [
    "src/_includes/diagrams/see-where-it-went/two-views.njk",
    "src/_includes/diagrams/push-without-apple/wake-path.njk",
    "src/_includes/docs/figures/wake-path.njk",
    "src/_includes/diagrams/trust-no-node/relay-view.njk",
    "src/_includes/diagrams/hiding-metadata/daily-mailbox.njk",
    "src/_includes/docs/figures/deploy-topologies.njk",
    "src/_includes/docs/figures/trust-boundaries.njk",
    "src/_includes/docs/figures/concepts-map.njk",
    "src/_includes/diagrams/funding/checks.njk",
  ]) {
    const src = readFileSync(file, "utf8");
    for (const [rect] of src.matchAll(/<rect\b[^>]*>/g)) {
      assert.doesNotMatch(rect, /stroke="(currentColor|var\(--fg\))"/, `${file}: ${rect}`);
    }
  }
  // The relay that is down is not faded on top of its dim colour.
  assert.doesNotMatch(readFileSync("src/_includes/diagrams/funding/zones.njk", "utf8"), /opacity="\.\d+"/);
});

// The transparency page's drawing, from an invoice to the page: its steps
// carry the set's pixel icons where one names the thing (the invoice, the
// ledger as a log of lines, the build's check) and are plain labelled boxes
// where none does; its boxes are outlined in the control hairline; a build
// that fails is an error, said in the text colour with the set's cross, never
// in the threat red, and the build that passes is no green box.
test("the transparency drawing: the set's pixel icons, hairline boxes, no red and no green", () => {
  const src = readFileSync("src/_includes/diagrams/funding/checks.njk", "utf8");
  const drawing = src.replace(/\{#[\s\S]*?#\}/g, "");
  assert.doesNotMatch(drawing, /var\(--(danger|status-ok|yes|ok)\)/, "a status colour in the drawing");
  for (const [name, size] of [["invoice", 24], ["log", 24], ["check", 24], ["cross", 12]]) {
    assert.match(drawing, new RegExp(`\\{%-? icon "${name}", ${size} -?%\\}`), `the set's ${name} icon at ${size} px`);
  }
  // No line icon left: every path outside the arrow head is an arrow.
  const paths = [...drawing.replace(/<defs>[\s\S]*?<\/defs>/, "").matchAll(/<path\b[^>]*>/g)].map((m) => m[0]);
  assert.ok(paths.length > 0);
  for (const path of paths) assert.match(path, /marker-end="url\(#checks-head\)"/, `a drawn line that is not an arrow: ${path}`);
  // Each step's box: the control hairline, or the accent for this page itself.
  const box = /<rect\b[^>]*>/.exec(drawing)[0];
  assert.match(box, /stroke="\{\{ 'var\(--accent\)' if k == 4 else 'var\(--border-control\)' \}\}"/, box);
  assert.match(box, /fill="\{\{ [^}]*'var\(--surface-card\)' \}\}"/, box);
  // The words and the cross of the failing build share the text colour.
  assert.match(drawing, /<g class="step" style="--i:5" color="currentColor"|<g class="step" style="--i:5" fill="currentColor"/);
  // Its words, order and text alternative stay, in both languages.
  for (const words of ['["invoice", "redacted", "ledger.csv", "build", "this page"]', '["facture", "caviardée", "ledger.csv", "build", "cette page"]', 'fail: "else the build fails"', 'fail: "sinon le build échoue"']) {
    assert.ok(src.includes(words), words);
  }
});
