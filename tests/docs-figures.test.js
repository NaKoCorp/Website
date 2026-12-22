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

test("the figure animations play under .is-revealed and stop under reduced motion", () => {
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
  const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  assert.match(reduced, /\.docs-anim[^{]*\{[^}]*animation: none/);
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
